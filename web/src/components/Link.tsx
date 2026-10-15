import type { MouseEvent, ReactNode } from 'react';
import { navigate } from '../routes.ts';

interface LinkProps {
  to: string;
  className?: string;
  children: ReactNode;
}

/** Lien interne : intercepté pour la navigation sans rechargement, `href` réel conservé. */
export function Link({ to, className, children }: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={onClick} className={className}>
      {children}
    </a>
  );
}
