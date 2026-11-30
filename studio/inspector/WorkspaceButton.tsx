import { Button } from '../../src/runtime/react-ui/uai/button';
import type { ComponentProps } from 'react';
export function WorkspaceButton({ className, ...props }: ComponentProps<'button'>) {
  const icon = className?.includes('icon-button');
  const row = className?.includes('file-row') || className?.includes('dom-row') || className?.includes('tab');
  return <Button type="button" variant={row ? 'ghost' : 'outline'} size={icon ? 'icon-xs' : 'xs'} className={["workspace-control", className].filter(Boolean).join(" ")} {...props} />;
}
