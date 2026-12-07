import React from "react";
import LandingPage from "./pages/LandingPage.jsx";
import AdminCrmPage from "./pages/AdminCrmPage.jsx";

export default function App() {
  const isAdmin = window.location.pathname.startsWith("/admin");
  return isAdmin ? <AdminCrmPage /> : <LandingPage />;
}
