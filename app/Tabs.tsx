import Link from "next/link";

const tabs = [["feed", "Feed"], ["new", "Post"], ["requests", "Requests"]];

export default function Tabs({ userId, active, onPick }: { userId: string; active: string; onPick?: (key: string) => void }) {
  return (
    <nav className="tabs">
      {tabs.map(([key, name]) => onPick ? (
        <button key={key} className={active === key ? "on" : ""} onClick={() => onPick(key)}>{name}</button>
      ) : (
        <Link key={key} href={`/?tab=${key}`}>{name}</Link>
      ))}
      <Link href={`/profile/${userId}`} className={active === "profile" ? "on" : ""}>Profile</Link>
    </nav>
  );
}