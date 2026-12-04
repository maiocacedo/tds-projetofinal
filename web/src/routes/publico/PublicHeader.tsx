import { Link, NavLink } from 'react-router-dom';
import { Logo } from '../../components';
import { paths } from '../paths';

export const HOW_IT_WORKS_ID = 'como-funciona';

const NAV_LINK_BASE =
  'nt-press min-h-11 items-center rounded-full px-2 text-sm hover:bg-superficie hover:text-tomate-escuro sm:px-3 sm:text-[15px]';
const NAV_LINK = `${NAV_LINK_BASE} font-semibold text-tinta`;

/** Cabeçalho das páginas públicas (landing e Sobre). O logo nunca é heading. */
export function PublicHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-linha bg-fundo/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-5 md:px-8">
        <Link
          to={paths.landing}
          aria-label="Nosso Teto, página inicial"
          className="nt-press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full"
        >
          <span className="inline-flex sm:hidden">
            <Logo size="sm" showWordmark={false} />
          </span>
          <span className="hidden sm:inline-flex">
            <Logo size="sm" />
          </span>
        </Link>
        <nav aria-label="Principal" className="flex items-center gap-1 md:gap-2">
          <Link to={`${paths.landing}#${HOW_IT_WORKS_ID}`} className={`${NAV_LINK} hidden md:inline-flex`}>
            Como funciona
          </Link>
          <NavLink
            to={paths.sobre}
            end
            className={({ isActive }) =>
              `${NAV_LINK_BASE} inline-flex ${isActive ? 'font-bold text-tomate-escuro' : 'font-semibold text-tinta'}`
            }
          >
            Sobre
          </NavLink>
          <Link to={paths.entrar} className={`${NAV_LINK} inline-flex`}>
            Entrar
          </Link>
          <Link
            to={paths.cadastro}
            className="nt-press inline-flex min-h-11 items-center rounded-full bg-tomate px-3 text-sm font-bold text-fundo hover:bg-tomate-escuro sm:px-5 sm:text-[15px]"
          >
            Criar conta
          </Link>
        </nav>
      </div>
    </header>
  );
}
