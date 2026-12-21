import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LazyMotion, MotionConfig } from 'motion/react';
import { lazy, Suspense, useState } from 'react';
import { Route, Routes } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { ToastProvider } from './hooks/useToast.jsx';
import { SiteLayout } from './layouts/SiteLayout.jsx';
import Home from './pages/Home.jsx';

const GoFake = lazy(() => import('./pages/GoFake.jsx'));
const ComeBack = lazy(() => import('./pages/ComeBack.jsx'));
const People = lazy(() => import('./pages/People.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Me = lazy(() => import('./pages/Me.jsx'));
const Chats = lazy(() => import('./pages/Chats.jsx'));
const Invite = lazy(() => import('./pages/Invite.jsx'));
const News = lazy(() => import('./pages/News.jsx'));
const Message = lazy(() => import('./pages/Message.jsx'));
const Question = lazy(() => import('./pages/Question.jsx'));
const About = lazy(() => import('./pages/About.jsx'));
const Guidelines = lazy(() => import('./pages/Guidelines.jsx'));
const Privacy = lazy(() => import('./pages/Privacy.jsx'));
const Terms = lazy(() => import('./pages/Terms.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));
// Visitors never download the administration code.
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'));

const motionFeatures = () => import('./utils/motion.js').then((module) => module.default);

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Trying again cannot fix a 4xx.
        retry: (count, err) => count < 2 && !(err.status >= 400 && err.status < 500),
      },
    },
  });

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="user"><LazyMotion features={motionFeatures}><ToastProvider>
          <Suspense fallback={<div className="min-h-dvh" />}>
            <Routes>
              <Route path="/admin/*" element={<AdminApp />} />
              <Route element={<SiteLayout />}>
                <Route index element={<Home />} />
                <Route path="go-fake" element={<GoFake />} />
                <Route path="come-back" element={<ComeBack />} />
                <Route path="people" element={<People />} />
                <Route path="u/:username" element={<Profile />} />
                <Route path="me" element={<Me />} />
                <Route path="chats" element={<Chats />} />
                <Route path="chats/:id" element={<Chats />} />
                <Route path="news" element={<News />} />
                <Route path="i/:token" element={<Invite />} />
                <Route path="m/:id" element={<Message />} />
                <Route path="question/:day" element={<Question />} />
                <Route path="about" element={<About />} />
                <Route path="guidelines" element={<Guidelines />} />
                <Route path="privacy" element={<Privacy />} />
                <Route path="terms" element={<Terms />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </Suspense>
        </ToastProvider></LazyMotion></MotionConfig>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
