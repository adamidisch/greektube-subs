import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { database } from "@/db/postgres";
import { ADMIN_SESSION_COOKIE, adminPassword, adminSessionToken, safeEqual } from "@/lib/admin-auth";
import { ensureAuthTables } from "@/lib/login-auth";
import styles from "./accounts.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Verified accounts · GreekTube Subs", robots: { index: false, follow: false } };

const copy = {
  el: {
    back: "Στατιστικά", profiles: "Όλα τα προφίλ", heading: "Επαληθευμένοι λογαριασμοί",
    subtitle: "Λογαριασμοί με επαληθευμένο email που συνδέθηκαν στο GreekTube Subs.",
    accounts: "Λογαριασμοί", active: "Σύνδεση τις τελευταίες 7 ημέρες", joined: "Πρώτη επαληθευμένη σύνδεση",
    lastLogin: "Τελευταία σύνδεση", watched: "Αποθηκευμένο ιστορικό προβολής", lastSaved: "Τελευταία αποθήκευση",
    progress: "Πρόοδος", noViews: "Δεν υπάρχει αποθηκευμένο ιστορικό προβολής.", empty: "Δεν υπάρχουν λογαριασμοί σε αυτή τη σελίδα.",
    detail: "Πλήρες προφίλ", sortNew: "Νεότεροι λογαριασμοί", sortActive: "Πρόσφατες συνδέσεις",
    previous: "Προηγούμενη", next: "Επόμενη", page: "Σελίδα", language: "Γλώσσα"
  },
  en: {
    back: "Analytics", profiles: "All profiles", heading: "Verified accounts",
    subtitle: "Accounts with a verified email that have signed in to GreekTube Subs.",
    accounts: "Accounts", active: "Signed in during the last 7 days", joined: "First verified sign-in",
    lastLogin: "Last sign-in", watched: "Saved viewing history", lastSaved: "Last saved",
    progress: "Progress", noViews: "No saved viewing history.", empty: "There are no accounts on this page.",
    detail: "Full profile", sortNew: "Newest accounts", sortActive: "Recent sign-ins",
    previous: "Previous", next: "Next", page: "Page", language: "Language"
  }
};

type History = { id: string; title: string | null; progress: string | null; lastWatched: string | null };
type Account = {
  email: string; username: string | null; profile_id: string | null; created_at: string;
  last_login_at: string | null; last_saved: string | null; videos: History[];
};
type Totals = { accounts: number; active: number };

export default async function AccountsPage({ searchParams }: {
  searchParams: Promise<{ lang?: string; order?: string; page?: string }>;
}) {
  const password = adminPassword();
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value || "";
  if (!password || !safeEqual(token, await adminSessionToken(password))) redirect("/admin/analytics");

  const params = await searchParams;
  const lang = params.lang === "en" ? "en" : "el";
  const locale = lang === "el" ? "el-CY" : "en-GB";
  const t = copy[lang];
  const order = params.order === "active" ? "active" : "new";
  const page = Math.min(500, Math.max(1, Math.floor(Number(params.page)) || 1));
  const size = 20;
  const dateFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Nicosia", hourCycle: "h23"
  });
  const formatDate = (value: string | null) => {
    const time = value ? new Date(value) : null;
    return time && Number.isFinite(time.getTime()) ? dateFormat.format(time) : "—";
  };
  const url = (target: number, sort = order, language = lang) =>
    "/admin/analytics/users/accounts?" + new URLSearchParams({ lang: language, order: sort, page: String(target) });
  await ensureAuthTables();
  const db = database();
  const [totals, rows] = await Promise.all([
    db.query(`select count(*)::int as accounts,
      count(*) filter(where last_login_at >= now() - interval '7 days')::int as active
      from auth_accounts`) as unknown as Promise<Totals[]>,
    db.query(`with selected as (
      select email, owner_key, created_at, last_login_at
      from auth_accounts
      order by case when $1='active' then last_login_at else created_at end desc nulls last, created_at desc, email
      limit $2 offset $3
    )
    select a.email, a.created_at, a.last_login_at, p.username, p.public_id::text as profile_id,
      ps.updated_at as last_saved, coalesce(history.videos, '[]'::jsonb) as videos
    from selected a
    left join user_profiles p using (owner_key)
    left join personal_states ps on ps.owner_key=a.owner_key
    left join lateral (
      select jsonb_agg(v order by v."lastWatched" desc nulls last, v.id) as videos
      from (
        select item->>'id' as id, coalesce(nullif(item->>'title',''),item->>'originalTitle') as title,
          item->>'progress' as progress, item->>'lastWatched' as "lastWatched"
        from jsonb_array_elements(case when jsonb_typeof(ps.value::jsonb->'videos')='array'
          then ps.value::jsonb->'videos' else '[]'::jsonb end) as item
        where item->>'id' ~ '^[A-Za-z0-9_-]{11}$'
          and (case when item->>'progress' ~ '^[0-9]+([.][0-9]+)?$' then (item->>'progress')::numeric > 0 else false end
            or case when item->>'lastPosition' ~ '^[0-9]+([.][0-9]+)?$' then (item->>'lastPosition')::numeric > 0 else false end
            or nullif(item->>'lastWatched','') is not null)
        order by item->>'lastWatched' desc nulls last, item->>'id'
        limit 12
      ) v
    ) history on true
    order by case when $1='active' then a.last_login_at else a.created_at end desc nulls last, a.created_at desc, a.email`,
    [order, size + 1, (page - 1) * size]) as unknown as Promise<Account[]>
  ]);
  const total = totals[0] ?? { accounts: 0, active: 0 };
  return (
    <main className={styles.page} lang={lang}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <Link href="/admin/analytics">{t.back}</Link>
          <nav className={styles.choices} aria-label={t.language}>
            <Link href={url(page, order, "el")} aria-current={lang === "el" ? "page" : undefined}>ΕΛ</Link>
            <Link href={url(page, order, "en")} aria-current={lang === "en" ? "page" : undefined}>EN</Link>
          </nav>
        </header>
        <div className={styles.intro}>
          <div><h1>{t.heading}</h1><p>{t.subtitle}</p></div>
          <Link href="/admin/analytics/users">{t.profiles}</Link>
        </div>
        <div className={styles.metrics}>
          <div><span>{t.accounts}</span><strong>{total.accounts.toLocaleString(locale)}</strong></div>
          <div><span>{t.active}</span><strong>{total.active.toLocaleString(locale)}</strong></div>
        </div>
        <nav className={styles.choices} aria-label={t.accounts}>
          <Link href={url(1, "new")} aria-current={order === "new" ? "page" : undefined}>{t.sortNew}</Link>
          <Link href={url(1, "active")} aria-current={order === "active" ? "page" : undefined}>{t.sortActive}</Link>
        </nav>
        <section className={styles.list} aria-label={t.accounts}>
          {rows.length === 0 && <p>{t.empty}</p>}
          {rows.slice(0, size).map(row => (
            <details className={styles.account} key={row.email}>
              <summary>
                <span><strong>{row.username || row.email}</strong>{row.username && <small>{row.email}</small>}</span>
                <span><small>{t.joined}</small>{formatDate(row.created_at)}</span>
                <span><small>{t.lastLogin}</small>{formatDate(row.last_login_at)}</span>
              </summary>
              <div className={styles.history}>
                <h2>{t.watched}</h2>
                <p>{t.lastSaved} · {formatDate(row.last_saved)}</p>
                {row.videos.length ? <ul>{row.videos.map((video, index) => (
                  <li key={video.id + index}>
                    <Link href={"/?video=" + encodeURIComponent(video.id)}>{video.title || video.id}</Link>
                    <span>{t.progress} {Math.max(0, Math.min(100, Math.round(Number(video.progress) || 0)))}% · {formatDate(video.lastWatched)}</span>
                  </li>
                ))}</ul> : <p>{t.noViews}</p>}
                {row.profile_id && <Link href={"/admin/analytics/users/" + encodeURIComponent(row.profile_id)}>{t.detail}</Link>}
              </div>
            </details>
          ))}
        </section>
        <nav className={styles.choices} aria-label={t.page}>
          {page > 1 && <Link href={url(page - 1)}>{t.previous}</Link>}
          <span>{t.page} {page}</span>
          {rows.length > size && page < 500 && <Link href={url(page + 1)}>{t.next}</Link>}
        </nav>
      </div>
    </main>
  );
}
