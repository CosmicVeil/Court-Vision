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
          lead="The short version: no ads, one tool that shows us how the site is used, and we only keep what Court Vision needs to work."
        />
        <p className="privacy-updated" data-enter style={enterDelay(1)}>Last updated: December 28, 2026</p>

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
            <h2 id="privacy-cookies-title">Cookies and visitor stats</h2>
            <p>
              Cookies are small files a website saves in your browser. Court Vision doesn't set any cookies of its own,
              and there are no ads. We do use <strong>Google Analytics</strong> to see how many people visit and which
              pages they use, so we know what to improve.
            </p>
            <p>
              Google Analytics sets its own cookies to tell visits apart. When you open a page, it tells Google which
              page you're on, which site sent you here, your browser, device and screen size, and roughly where you are
              (country or city, worked out from your internet address). It doesn't get your name, email or anything
              from your account.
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
              To remember a few things between visits, we save some information in your browser, on your own device.
              Here's everything we save there:
            </p>
            <ul className="privacy-list">
              <li><strong>Your login</strong>, so you stay signed in. It stops working after 24 hours.</li>
              <li><strong>Your account details:</strong> your account number, name, email and fantasy scoring setting, plus the order of your home page if you've set one. We use them to show your profile and set up your pages.</li>
              <li><strong>Your last recommendations and game picks</strong>, if you were logged in when you opened them, so we can still show them when our site is having problems. They're linked to your account number, and this copy is never sent to us.</li>
              <li><strong>Light or dark mode</strong>, if you've picked one.</li>
              <li><strong>The days you opened certain home page sections</strong>, so the ones you use most can come first. We keep the dates for two weeks, and whether you switched this off. If you arrange the sections while logged out, that order is saved here too. Each account used in this browser has its own list, and so do visits while logged out. These dates are never sent to us or to Google. You can switch this off or reset it under Customize on the home page.</li>
              <li><strong>An old favourites list</strong>, only if you picked favourites before they were saved to accounts. We ask before adding it to your account, and remove it from your browser once every player is saved. If you say No, we remember which account said so, so we don't ask again.</li>
            </ul>
            <p>
              Logging out removes your login, your account details, and your last recommendations and game picks. The home
              page dates stay, so your home page looks the same when you come back, but each one is still removed after two
              weeks. To remove everything, clear this site's data in your browser settings.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-account-title" data-enter style={enterDelay(5)}>
            <p className="privacy-eyebrow">03</p>
            <h2 id="privacy-account-title">If you make an account</h2>
            <p>Here's what we keep on our side, and nothing more:</p>
            <ul className="privacy-list">
              <li>Your first name, last name and email, so you can sign in and see your profile.</li>
              <li>Your password, scrambled so that we can't read it. We never store the password itself.</li>
              <li>When you created your account.</li>
              <li>The players you save (their name, player number, team, position and when you saved them) and your fantasy scoring setting, so they're there on any device you sign in on.</li>
              <li>The order of your home page sections, only if you drag them into place under Customize on the home page while signed in. Switching personal order back on, or Reset, removes it.</li>
            </ul>
            <p>
              While you're signed in, we also keep a scrambled copy of your login, so we can recognise you. It's deleted
              when you log out, and stops working after 24 hours either way.
            </p>
            <p>
              If you ask to reset your password, we keep a scrambled copy of the link we email you. The link stops working
              after 30 minutes. Using it deletes our copy and signs you out everywhere. If you don't use it, our copy is
              deleted the next time anyone asks for a reset.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-third-parties-title" data-enter style={enterDelay(6)}>
            <p className="privacy-eyebrow">04</p>
            <h2 id="privacy-third-parties-title">Other services involved</h2>
            <p>
              Google Analytics, described in section 01, gets basic information about your visit.
            </p>
            <p>
              Two companies run the site for us: Vercel shows you the pages, and Render runs the part that looks up stats
              and accounts. Like most companies that run websites, they may keep a record of each visit, such as your
              internet address (IP address) and the time.
            </p>
            <p>
              Password reset emails are sent through Resend, which gets your email address and the message. We only
              use it when someone asks to reset your password.
            </p>
            <p>
              NBA stats come from public sources, and we collect them ourselves. Player photos and team logos load
              straight from NBA.com and ESPN, so those sites can see your internet address and browser when a picture
              loads. Our fonts come from our own site.
            </p>
            <p>Links to other sites, like GitHub, take you to those sites, where their own privacy policies apply.</p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-data-use-title" data-enter style={enterDelay(7)}>
            <p className="privacy-eyebrow">05</p>
            <h2 id="privacy-data-use-title">What we'll never do</h2>
            <p>
              We don't sell your data or use it for advertising. Apart from what
              the services in sections 01 and 04 receive, we don't share it with anyone.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-open-source-title" data-enter style={enterDelay(8)}>
            <p className="privacy-eyebrow">06</p>
            <h2 id="privacy-open-source-title">Don't just take our word for it</h2>
            <p>
              The code behind Court Vision is public, so anyone can check that this page matches what the site really does.
              It's all on{" "}
              <a href="https://github.com/CosmicVeil/Court-Vision" target="_blank" rel="noreferrer">GitHub</a>.
            </p>
          </section>

          <section className="privacy-card" aria-labelledby="privacy-choices-title" data-enter style={enterDelay(9)}>
            <p className="privacy-eyebrow">07</p>
            <h2 id="privacy-choices-title">You're in control</h2>
            <p>You can log out at any time, or clear this site's data in your browser.</p>
            <p>
              To stop Google Analytics, you can block its cookies in your browser settings, use an ad blocker, or install
              Google's{" "}
              <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noreferrer">
                opt-out browser add-on
              </a>
              . The site works the same either way.
            </p>
            <p>
              You can also delete your account yourself from your <Link to="/profile">Profile page</Link>. After you
              confirm with your password, we permanently delete everything in section 03: your
              name, email, password, sign-up date, saved players, fantasy scoring setting and logins, plus your home page order if you set one.
              It happens straight away, you're signed out on every device, and it can't be undone.
            </p>
            <p>
              Deleting your account also removes its home page dates from the browser you do it in. In any other browser they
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
