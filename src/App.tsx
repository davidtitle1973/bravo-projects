import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './lib/session';
import { Shell } from './components/Shell';
import { Login } from './pages/Login';
import { MyWork } from './pages/MyWork';
import { Today } from './pages/Today';
import { Projects } from './pages/Projects';
import { ProjectPage } from './pages/ProjectPage';
import { People } from './pages/People';
import { OAuthConsent } from './pages/OAuthConsent';
import { Inbox } from './pages/Inbox';
import { Schedule } from './pages/Schedule';
import { Overview } from './pages/Overview';
import { Automations } from './pages/Automations';

export function App() {
  const { session, loading, can, me } = useSession();
  if (loading) return <div className="splash" />;
  if (!session) return <Login />;
  if (window.location.pathname === '/oauth/consent') return <OAuthConsent />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/my-tasks" element={<MyWork />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/schedule" element={<Schedule />} />
        {me && me.role !== 'freelancer' && <Route path="/overview" element={<Overview />} />}
        {me && me.role !== 'freelancer' && <Route path="/automations" element={<Automations />} />}
        <Route path="/projects" element={<Projects />} />
        <Route path="/projects/:id" element={<ProjectPage />} />
        {can('managePeople') && <Route path="/people" element={<People />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
