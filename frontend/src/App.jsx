import { BrowserRouter as Router, Outlet, Routes, Route } from "react-router-dom";
import Home from "./pages/Home.jsx";
import Stats from "./pages/Stats.jsx";
import Standings from "./pages/Standings.jsx";
import Team from "./pages/Team.jsx";
import Recommendations from "./pages/Recommendations.jsx";
import Favourites from "./pages/Favourites.jsx";
import Login from "./pages/Login.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import SignUp from "./pages/SignUp.jsx";
import LiveGames from "./pages/LiveGames.jsx";
import LiveGameDetail from "./pages/LiveGameDetail.jsx";
import RecommendationChart from "./pages/RecommendationChart.jsx";
import Predictions from "./pages/Predictions.jsx";
import GamePredictions from "./pages/GamePredictions.jsx";
import GameRecommendations from "./pages/GameRecommendations.jsx";
import PlayerPage from "./pages/PlayerPage.jsx";
// Contact page temporarily hidden (see siteNav.js).
// import Contact from "./pages/Contact.jsx";
import Privacy from "./pages/Privacy.jsx";
import Profile from "./pages/Profile.jsx";
import NotFound from "./pages/NotFound.jsx";
import AppShell from "./components/AppShell.jsx";


function App() {
  return (
    <Router>
      <Routes>
        {/* Layout route: every page renders inside AppShell, below the shared header. */}
        <Route element={<AppShell />}>
          {/* The <main> landmark for pages that don't draw their own. Exactly one per page: a page that
              renders <main> itself belongs in the list below this group. */}
          <Route element={<main><Outlet /></main>}>
            <Route path="/" element={<Home />} />
            <Route path="/stats" element={<Stats />} />
            <Route path="/standings" element={<Standings />} />
            <Route path="/teams/:tricode" element={<Team />} />
            <Route path="/recommendations" element={<Recommendations />} />
            {/* Static segment, so it wins over /recommendations/:stat below. */}
            <Route path="/recommendations/games" element={<GameRecommendations />} />
            <Route path="/favourites" element={<Favourites />} />
            <Route path="/games" element={<LiveGames />} />
            <Route path="/predictions" element={<Predictions />} />
            <Route path="/predictions/games" element={<GamePredictions />} />
            {/* By NBA.com person ID; rows that only carry a name use the by-name form. */}
            <Route path="/players/:playerId" element={<PlayerPage />} />
            <Route path="/players/by-name/:name" element={<PlayerPage />} />
            <Route
              path="/recommendations/:stat"
              element={<RecommendationChart />}
            />
          </Route>
          <Route path="/login" element={<Login />} />
          <Route path="/create-account" element={<SignUp />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/games/:gameId" element={<LiveGameDetail />} />
          {/* <Route path="/contact" element={<Contact />} /> */}
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;
