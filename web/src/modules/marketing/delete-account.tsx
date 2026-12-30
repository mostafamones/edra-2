import { authHref } from "@/lib/routing";
import type { NavProps } from "./nav";
import { headingClass, MarketingPage } from "./page";

const apps = [
  { app: "Edra", steps: "Settings → Delete account" },
  { app: "Edra Student", steps: "Profile → Security → Delete account" },
];

const erased = [
  "Your name, display name and profile picture",
  "Your phone number, password and every way to sign in",
  "Your notification devices and preferences",
  "Your academy memberships, and you are signed out everywhere",
];

const kept = [
  "Attendance, marks, messages and other academy records stay with the academy, shown as “Deleted user”.",
  "An academy keeps its own copy of a student’s name and phone numbers.",
];

/**
 * The public account deletion page the app stores link to: where deletion starts in each app and on the web, and
 * what it erases. It names both apps as listed in the stores and needs no app installed.
 */
export function MarketingDeleteAccount(props: NavProps) {
  return (
    <MarketingPage {...props}>
      <section aria-labelledby="delete-heading" className="cl-ruled">
        <div className="mx-auto w-full max-w-3xl px-4 pt-32 pb-24 sm:px-8 lg:pt-28">
          <h1 id="delete-heading" className={headingClass}>Delete your Edra account</h1>
          <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-(--ink-soft)">
            You can delete your account yourself, in either app or on the web. Deletion is immediate and can’t be undone.
          </p>

          <h2 className="mt-14 font-heading text-2xl font-semibold tracking-tight">In the app</h2>
          <dl className="mt-5 divide-y divide-(--rule) border-y border-(--rule)">
            {apps.map(({ app, steps }) => (
              <div key={app} className="flex flex-col gap-1 py-4 sm:flex-row sm:gap-6">
                <dt className="font-medium sm:w-40">{app}</dt>
                <dd className="text-(--ink-soft)">{steps}</dd>
              </div>
            ))}
          </dl>

          <h2 className="mt-14 font-heading text-2xl font-semibold tracking-tight">On the web</h2>
          <p className="mt-4 max-w-[60ch] leading-relaxed text-(--ink-soft)">
            Sign in, open Security and choose Delete account.
          </p>
          <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
            <a href={authHref("login", "staff", "/account")} className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">Sign in as staff</a>
            <a href={authHref("login", "student", "/profile")} className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">Sign in as a student</a>
          </div>

          <div className="mt-14 grid gap-10 sm:grid-cols-2">
            <div>
              <h2 className="font-heading text-xl font-semibold tracking-tight">What is erased</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-(--ink-soft)">
                {erased.map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
            <div>
              <h2 className="font-heading text-xl font-semibold tracking-tight">What academies keep</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-(--ink-soft)">
                {kept.map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
          </div>

          <p className="mt-14 max-w-[60ch] leading-relaxed text-(--ink-soft)">
            If you own an academy, transfer or delete it before deleting your account.
          </p>
        </div>
      </section>
    </MarketingPage>
  );
}
