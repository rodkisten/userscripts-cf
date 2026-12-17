import { accountId } from './list-cache';
import { ownedLists, fetchMembers, addMember } from './list-api';
import { mosaicoRequest } from './mosaico-client';
import { syncMosaicoList } from './mosaico-sync';
import {
  claimOperation,
  isRecoverable,
  type Operation,
} from './mosaico-operation-protocol';
import { startHeartbeat } from './mosaico-heartbeat';

type Payload = {
  sourceListId: string;
  targetListId: string;
  userIds: string[];
};

type Progress = (done: number, total: number) => void;

function parsePayload(raw: string): Payload {
  const payload = JSON.parse(raw) as Payload;
  const { sourceListId, targetListId, userIds } = payload;

  if (
    !Array.isArray(userIds) ||
    !userIds.length ||
    userIds.length > 80 ||
    sourceListId === targetListId ||
    ![sourceListId, targetListId, ...userIds].every(
      (x) => typeof x === 'string' && /^\d{1,30}$/.test(x),
    )
  ) {
    throw Error('Payload inválido');
  }

  return {
    sourceListId,
    targetListId,
    userIds: [...new Set(userIds)],
  };
}

async function findOperation(account: string, id: string) {
  const operations = await mosaicoRequest<Operation[]>(
    account, 'GET', '/operations',
  );

  const operation = operations.find(
    (item) => item.id === id && isRecoverable(item),
  );

  if (!operation) {
    throw Error('Operação indisponível');
  }

  return parsePayload(operation.payload);
}

async function verifyLists(
  payload: Payload,
  signal: AbortSignal,
) {
  const owned = await ownedLists(signal);

  if (!owned.some((l) => l.id === payload.targetListId)) {
    throw Error('Destino não pertence à conta');
  }

  const source = new Set(
    (await fetchMembers(payload.sourceListId, signal))
      .map((member) => member.userId),
  );

  if (!payload.userIds.every((id) => source.has(id))) {
    throw Error('Origem não confirma todos os membros');
  }

  return new Set(
    (await fetchMembers(payload.targetListId, signal))
      .map((member) => member.userId),
  );
}

async function copyMembers(
  account: string,
  id: string,
  payload: Payload,
  existing: Set<string | undefined>,
  progress: Progress,
  signal: AbortSignal,
) {
  const guard = () => {
    if (account !== accountId()) {
      throw Error('Conta alterada');
    }
  };

  signal.throwIfAborted();

  const operation = await claimOperation(account, id, guard);

  const heartbeat = startHeartbeat(
    operation.heartbeat,
    signal,
  );

  let done = 0;
  const total = payload.userIds.length;

  try {
    const remote = await operation.members();

    const completed = new Set(
      remote
        .filter((member) => member.status === 'complete')
        .map((member) => member.user_id),
    );

    for (const userId of payload.userIds) {
      heartbeat.signal.throwIfAborted();
      guard();

      if (!completed.has(userId)) {
        if (!existing.has(userId)) {
          await operation.heartbeat();

          await addMember(
            payload.targetListId,
            userId,
            heartbeat.signal,
          );

          existing.add(userId);
        }

        await operation.completeMember(userId);
      }

      done++;
      progress(done, total);
    }

    await heartbeat.stop();
    heartbeat.signal.throwIfAborted();

    await operation.finish(done, total);
  } catch (error) {
    await heartbeat.stop();

    try {
      await operation.fail(done, total);
    } catch {
      // Lost leases must expire naturally.
    }

    throw error;
  }
}

export async function executeMosaicoCopy(
  id: string,
  progress: Progress,
  signal: AbortSignal,
) {
  const account = accountId();

  if (!account || !/^[a-f0-9-]{36}$/i.test(id)) {
    throw Error('Operação inválida');
  }

  if (!navigator.locks) {
    throw Error('Web Locks indisponível');
  }

  return navigator.locks.request(
    'x3:mosaico:operations:' + account,
    { signal },
    async () => {
      signal.throwIfAborted();

      if (account !== accountId()) {
        throw Error('Conta alterada');
      }

      const payload = await findOperation(account, id);
      const existing = await verifyLists(payload, signal);

      await copyMembers(
        account, id, payload, existing, progress, signal,
      );

      await syncMosaicoList(
        payload.targetListId, progress, signal,
      );
    },
  );
}
