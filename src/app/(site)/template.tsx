/** Re-mounts on every navigation, so each page fades in smoothly. */
export default function SiteTemplate({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="page-enter">{children}</div>;
}
