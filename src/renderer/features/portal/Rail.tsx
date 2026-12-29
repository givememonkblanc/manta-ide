import type { ReactElement } from "react";
import { ClipboardList, FolderGit2, Home, Stamp, Users } from "lucide-react";

import type { UiLang } from "../../i18n";
import type { PortalPage } from "./Portal";
import { portalStrings } from "./strings";

export type ShellPage = PortalPage | "work";

interface RailProps {
  page: ShellPage;
  lang: UiLang;
  /** Things waiting for the person: requests to decide, sessions stopped at a question. */
  badge: number;
  onPage: (page: ShellPage) => void;
}

/** The groupware menu. Always there, so the desk is one click from any folder. */
export function Rail({ page, lang, badge, onPage }: RailProps) {
  const s = portalStrings(lang);
  const item = (id: ShellPage, label: string, icon: ReactElement, count = 0) => (
    <button
      className={`rail-btn ${page === id ? "active" : ""}`}
      aria-current={page === id ? "page" : undefined}
      onClick={() => onPage(id)}
    >
      {icon}
      <span>{label}</span>
      {count > 0 && <span className="rail-badge">{count > 99 ? "99+" : count}</span>}
    </button>
  );
  return (
    <nav className="rail" aria-label="Pado">
      <div className="rail-brand">
        <img src="./manta-icon.png" alt="Manta" />
      </div>
      {item("home", s.home, <Home size={18} />, badge)}
      {item("orders", s.orders, <ClipboardList size={18} />)}
      {item("approvals", s.approvals, <Stamp size={18} />)}
      {item("seats", s.seats, <Users size={18} />)}
      <div className="rail-sep" />
      {item("work", s.work, <FolderGit2 size={18} />)}
    </nav>
  );
}
