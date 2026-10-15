import { createHashRouter } from "react-router";
import { Root } from "./components/Root";
import { LoginPage } from "./components/LoginPage";
import { Dashboard } from "./components/Dashboard";
import { StudentDashboard } from "./components/StudentDashboard";
import { ProfessorDashboard } from "./components/ProfessorDashboard";
import { RouteErrorScreen } from "./components/ErrorScreens";

export const router = createHashRouter([
  {
    path: "/",
    Component: Root,
    // A screen that fails to render shows a way out (reload, sign out) instead of the router's developer page.
    ErrorBoundary: RouteErrorScreen,
    children: [
      { index: true, Component: LoginPage },
      { path: "dashboard", Component: Dashboard },
      { path: "student-dashboard", Component: StudentDashboard },
      { path: "professor-dashboard", Component: ProfessorDashboard },
    ],
  },
]);
