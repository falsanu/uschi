import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { HomePage } from './pages/Home.page';
import { HudsPage } from './pages/Huds.page';

const router = createBrowserRouter([
  {
    path: '/',
    element: <HomePage />,
  },
  {
    path: '/huds',
    element: <HudsPage />,
  },
]);

export function Router() {
  return <RouterProvider router={router} />;
}
