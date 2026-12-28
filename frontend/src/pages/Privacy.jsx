import "./Privacy.css";
import { Link } from "react-router-dom";
import PageHero from "../components/PageHero";
import { enterDelay } from "../utils/scrollReveal";

function Privacy() {
  return (
    <main className="privacy-page">
      <div className="privacy-ambient privacy-ambient-one" aria-hidden="true" />
      <div className="privacy-ambient privacy-ambient-two" aria-hidden="true" />

      <div className="privacy-shell">
        <PageHero
          eyebrow="PRIVACY & COOKIES"
          title="Privacy &"
          accent="Cookies"
          lead="The short version: no ads, one analytics tool so we can see how the site is used, and we only keep what Court Vision needs to work."
        />
        <p className="privacy-updated" data-enter style={enterDelay(1)}>Last updated: December 27, 2026</p>

        <aside className="privacy-disclaimer" role="note" data-enter style={enterDelay(2)}>
          <p className="privacy-label">DISCLAIMER</p>
          <p>
            We wrote this page ourselves and it has <strong>not been reviewed by a lawyer</strong>.
            It's our honest description of how the site works, not legal advice.
          </p>
        </aside>

        <div className="privacy-sections">
          <section className="privacy-card" aria-labelledby="privacy-cookies-title" data-enter style={enterDelay(3)}>
            <p className="privacy-eyebrow">01</p>
            <h2 id="privacy-cookies-title">Cookies and analytics</h2>
            <p>
              Court Vision doesn't set any cookies of its own, and there are no ad scripts. We do use{" "}
              <strong>Google Analytics</strong> to understand how many people visit and which pages they use, so we
              know what to improve.
            </p>
            <p>
              Google Analytics sets its own cookies (named <code>_ga</code> and <code>_ga_...</code>) to tell
              visits apart. When you load a page, it sends Google the page you're on, the site that sent you here,
              your browser, device and screen size, and your rough location (country or city, worked out from your IP
              address). It doesn't receive your name, email or anything from your account.
            </p>
            <p>
              Google handles this data under its own{" "}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">privacy policy</a>.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-browser-title" data-enter style={enterDelay(4)}>
            <p className="privacy-eyebrow">02</p>
            <h2 id="privacy-browser-title">What we save in your browser</h2>
            <p>
              To remember a few things between visits, we use your browser's localStorage. It isn't a cookie, but it
              works in a similar way: the data stays on your device. Here's everything we put there:
            </p>
            <ul className="privacy-list">
              <li><code>authToken</code> keeps you signed in. It's a random token that stops working after 24 hours.</li>
              <li><code>user</code> holds your account id, name, email and fantasy scoring setting, so we can show your profile. It also holds your home page order, if you've set one.</li>
              <li><code>nba_favorites</code> is only there if you favourited players before we moved favourites to accounts. We ask before adding that old list to your account, and remove it from your browser once every player is saved.</li>
              <li><code>nba_favorites_declined</code> holds the account ids that answered No to that question, so we don't ask them again. It goes when the old list does.</li>
              <li><code>courtvision-last-answers</code> keeps the last recommendations and game picks you loaded while logged in, so we can still show them if our server can't be reached. It's stored under your account id and never sent to us.</li>
              <li><code>courtvision-theme</code> remembers whether you picked light or dark mode.</li>
              <li><code>courtvision-home</code> remembers which days you opened a few sections, for two weeks, so your home page can show what you use most first. It saves only the dates, whether you switched this off and, when you're logged out, the order you dragged the sections into. Each account used in this browser has its own list, stored under its account id, and so do visits while logged out. These dates are never sent to us or to Google Analytics. You can switch it off or reset it under Customize on the home page.</li>
            </ul>
            <p>
              Logging out removes <code>authToken</code>, <code>user</code> and <code>courtvision-last-answers</code>. Reset on the home page clears your dates in{" "}
              <code>courtvision-home</code>. Logging out keeps them, so your home page is the same when you come back; they still expire after two weeks. To clear everything, clear this site's data in your browser settings.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-account-title" data-enter style={enterDelay(5)}>
            <p className="privacy-eyebrow">03</p>
            <h2 id="privacy-account-title">If you make an account</h2>
            <p>Here's what we keep in our database, and nothing more:</p>
            <ul className="privacy-list">
              <li>Your first name, last name and email, so you can sign in and see your profile.</li>
              <li>Your password, stored only as a salted hash. We never store the password itself.</li>
              <li>When you created your account.</li>
              <li>The players you save (id, name, team, position and when you saved them) and your fantasy scoring setting, so they're there on any device you sign in on.</li>
              <li>The order of your home page sections, only if you drag them into place under Customize on the home page while signed in. Switching personal order back on, or Reset, removes it.</li>
            </ul>
            <p>
              When you sign in, we store a one-way hash of your sign-in token, not the token itself. It's deleted
              when you log out and expires after 24 hours either way.
            </p>
            <p>
              If you ask to reset your password, we store a one-way hash of the link we email you. The link expires
              after 30 minutes, and using it deletes the hash and signs you out everywhere. The hash of an unused link
              is deleted the next time someone asks for a reset.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-third-parties-title" data-enter style={enterDelay(6)}>
            <p className="privacy-eyebrow">04</p>
            <h2 id="privacy-third-parties-title">Other services involved</h2>
            <p>
              Our fonts (Inter and Barlow Condensed) are served from our own site, so loading a page doesn't send
              anything to Google Fonts.
            </p>
            <p>
              Google Analytics, described in section 01, receives basic usage data about your visit.
            </p>
            <p>
              The website runs on Vercel and the API runs on Render. Like any web host, they may keep standard server
              logs, such as your IP address and the time of each request.
            </p>
            <p>
              Password reset emails are sent through Resend, which receives your email address and the message. We only
              use it when someone asks to reset your password.
            </p>
            <p>
              NBA stats come from public sources. Our server fetches them, so your browser never contacts those
              sources directly.
            </p>
            <p>Links to other sites, like GitHub, take you to those sites, where their own privacy policies apply.</p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-data-use-title" data-enter style={enterDelay(7)}>
            <p className="privacy-eyebrow">05</p>
            <h2 id="privacy-data-use-title">What we'll never do</h2>
            <p>
              We don't sell your data or use it for advertising. Apart from the usage data Google Analytics collects
              (section 01) and the reset emails Resend delivers (section 04), we don't share it with anyone.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-open-source-title" data-enter style={enterDelay(8)}>
            <p className="privacy-eyebrow">06</p>
            <h2 id="privacy-open-source-title">Don't just take our word for it</h2>
            <p>
              Court Vision is open source. If you want to check that this page matches what the code actually does,
              it's all on{" "}
              <a href="https://github.com/CosmicVeil/Court-Vision" target="_blank" rel="noreferrer">GitHub</a>.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-choices-title" data-enter style={enterDelay(9)}>
            <p className="privacy-eyebrow">07</p>
            <h2 id="privacy-choices-title">You're in control</h2>
            <p>You can log out at any time, or clear this site's data in your browser.</p>
            <p>
              To stop Google Analytics, you can block its cookies in your browser, use a content blocker, or install
              Google's{" "}
              <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noreferrer">
                opt-out browser add-on
              </a>
              . The site works the same either way.
            </p>
            <p>
              You can also delete your account yourself from your <Link to="/profile">Profile page</Link>. After you
              confirm with your password, we permanently delete everything in section 03 from our database: your
              name, email, password hash, sign-up date, saved players, fantasy scoring setting and sign-in tokens, plus your home page order if you set one.
              It happens straight away, you're signed out on every device, and it can't be undone.
            </p>
            <p>
              Deleting your account also removes its visit dates from the browser you do it in; in any other browser they
              stay until you clear this site's data. Your light/dark choice lives only in your browser, along with any old
              favourites list you haven't moved to an account, so it stays there until you clear this site's data too.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-changes-title" data-enter style={enterDelay(10)}>
            <p className="privacy-eyebrow">08</p>
            <h2 id="privacy-changes-title">If anything changes</h2>
            <p>If we change how Court Vision handles your data, we'll update this page and the date at the top.</p>
          </section>
        </div>

        <footer className="privacy-footer" data-enter style={enterDelay(11)}>
          <span>COURT VISION</span>
        </footer>
      </div>
    </main>
  );
}

export default Privacy;
