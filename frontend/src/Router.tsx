import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { AppLayout } from './components/AppLayout/AppLayout';
import { PageError } from './components/AppLayout/PageError';
import { CommutePage } from './pages/Commute.page';
import { DrawPage } from './pages/Draw.page';
import { GifsPage } from './pages/Gifs.page';
import { HomePage } from './pages/Home.page';
import { HudsPage } from './pages/Huds.page';
import { TasksPage } from './pages/Tasks.page';
import { VideoPage } from './pages/Video.page';
import { VoicePage } from './pages/Voice.page';
import { WatchfacePage } from './pages/Watchface.page';

// every path here is also served as index.html by the webserver
// (frontendPages in Uschi/src/commands/webserver), keep both in step
const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      {
        // a crashing page renders inside the layout, navigation stays
        errorElement: <PageError />,
        children: [
          { path: '/', element: <HomePage /> },
          { path: '/video', element: <VideoPage /> },
          { path: '/weg', element: <CommutePage /> },
          { path: '/tasks', element: <TasksPage /> },
          { path: '/huds', element: <HudsPage /> },
          { path: '/malen', element: <DrawPage /> },
          { path: '/uhr', element: <WatchfacePage /> },
          { path: '/gifs', element: <GifsPage /> },
          { path: '/sprechen', element: <VoicePage /> },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export function Router() {
  return <RouterProvider router={router} />;
}
