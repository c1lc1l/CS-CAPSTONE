import { createHashRouter } from "react-router";
import { Root } from "./components/Root";
import { LoginPage } from "./components/LoginPage";
import { Dashboard } from "./components/Dashboard";
import { StudentDashboard } from "./components/StudentDashboard";
import { ProfessorDashboard } from "./components/ProfessorDashboard";

export const router = createHashRouter([
  {
    path: "/",
    Component: Root,
    children: [
      { index: true, Component: LoginPage },
      { path: "dashboard", Component: Dashboard },
      { path: "student-dashboard", Component: StudentDashboard },
      { path: "professor-dashboard", Component: ProfessorDashboard },
    ],
  },
]);
