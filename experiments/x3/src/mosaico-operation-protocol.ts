import { mosaicoRequest } from './mosaico-client';

export type Operation = {
  id: string;
  status: string;
  payload: string;
  attempts?: number;
  lease_until?: number | null;
};

export type OperationMember = {
  user_id: string;
  status: 'pending' | 'complete' | 'failed';
};

type Claim = {
  lease_token?: string;
};

export function isRecoverable(operation: Operation) {
  return (
    operation.status === 'pending' ||
    (
      operation.status === 'running' &&
      typeof operation.attempts === 'number' &&
      operation.attempts < 5 &&
      (operation.lease_until ?? 0) <= Date.now()
    )
  );
}

export async function claimOperation(
  account: string,
  id: string,
  guard: () => void,
) {
  const path = '/operations/' + id;

  guard();

  const claim = await mosaicoRequest<Claim>(
    account, 'POST', path + '/claim',
  );

  const lease = claim?.lease_token;

  const request = <T>(
    method: 'GET' | 'POST',
    suffix: string,
    body?: unknown,
  ) => {
    guard();

    return mosaicoRequest<T>(
      account, method, path + suffix, body, lease,
    );
  };

  return {
    modern: Boolean(lease),

    async members(): Promise<OperationMember[]> {
      if (!lease) return [];

      const rows = await request<OperationMember[]>(
        'GET', '/members',
      );

      if (!Array.isArray(rows)) {
        throw Error('Progresso remoto inválido');
      }

      return rows;
    },

    async heartbeat() {
      if (lease) {
        await request('POST', '/heartbeat');
      }
    },

    async completeMember(userId: string) {
      if (lease) {
        await request(
          'POST',
          '/members/' + userId,
          { status: 'complete' },
        );
      }
    },

    async finish(done: number, total: number) {
      await request('POST', '/result', {
        status: 'complete',
        detail: `Confirmados: ${done}/${total}`,
      });
    },

    async fail(done: number, total: number) {
      await request('POST', '/result', {
        status: 'failed',
        detail: `Confirmados: ${done}/${total}. Verifique o destino.`,
        ...(lease ? { retry: true } : {}),
      });
    },
  };
}
