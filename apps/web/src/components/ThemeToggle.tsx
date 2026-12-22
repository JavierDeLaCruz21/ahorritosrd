import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { cn } from './ui';

interface ThemeToggleProps {
  className?: string;
  /** En escritorio se muestra como una fila con texto; en móvil, solo el icono. */
  showLabel?: boolean;
}

/**
 * Botón para alternar entre el tema claro y el oscuro.
 * El icono indica el modo al que se cambiará: luna = pasar a oscuro, sol = pasar a claro.
 */
export function ThemeToggle({ className, showLabel = false }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  const icon = isDark ? (
    <Sun className="size-[19px] shrink-0" aria-hidden="true" />
  ) : (
    <Moon className="size-[19px] shrink-0" aria-hidden="true" />
  );

  if (showLabel) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        className={cn(
          'flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-ink-soft transition hover:bg-surface-2 hover:text-ink active:scale-[0.98]',
          className,
        )}
        title={label}
      >
        {icon}
        {isDark ? 'Modo claro' : 'Modo oscuro'}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn('icon-btn', className)}
      aria-label={label}
      title={label}
    >
      {icon}
    </button>
  );
}
