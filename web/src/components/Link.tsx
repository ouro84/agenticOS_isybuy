import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { navigate } from '../routes.ts';

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'> {
  to: string;
  className?: string;
  /** Lien de la page affichée (`aria-current="page"`). */
  current?: boolean;
  children: ReactNode;
  /** Attributs `data-*` (état d'un voyant, d'un onglet). */
  [data: `data-${string}`]: string | undefined;
}

/** Lien interne : intercepté pour la navigation sans rechargement, `href` réel conservé. Les autres attributs passent. */
export function Link({ to, className, current, children, ...rest }: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a {...rest} href={to} onClick={onClick} className={className} aria-current={current ? 'page' : undefined}>
      {children}
    </a>
  );
}
