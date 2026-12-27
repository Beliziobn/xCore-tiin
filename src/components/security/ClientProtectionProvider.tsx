/**
 * Provedor de Proteção Leve do Cliente (SIGRE)
 *
 * Mantém a navegação, cópia/colagem, correcção ortográfica e atalhos naturais do navegador
 * totalmente funcionais para o trabalho diário dos funcionários, impedindo apenas
 * silenciosamente o arraste acidental de imagens institucionais para fora da janela.
 */

import React, { useEffect } from 'react';

interface ClientProtectionProviderProps {
  children: React.ReactNode;
}

export const ClientProtectionProvider: React.FC<ClientProtectionProviderProps> = ({ children }) => {
  useEffect(() => {
    const handleDragStart = (e: DragEvent) => {
      const target = e.target;
      const el =
        target instanceof HTMLElement
          ? target
          : target instanceof Node && target.parentElement instanceof HTMLElement
          ? target.parentElement
          : null;
      if (!el) return;

      const isImage =
        el.tagName === 'IMG' ||
        el.tagName === 'PICTURE' ||
        (typeof el.closest === 'function' && Boolean(el.closest('img, picture')));

      if (isImage) {
        e.preventDefault();
      }
    };

    window.addEventListener('dragstart', handleDragStart, { capture: true });
    return () => {
      window.removeEventListener('dragstart', handleDragStart, { capture: true });
    };
  }, []);

  return <>{children}</>;
};
