import React, { Suspense, lazy } from "react";
import LandingPage from "./pages/LandingPage.jsx";

const AdminCrmPage = lazy(() => import("./pages/AdminCrmPage.jsx"));

export default function App() {
  const isAdmin = window.location.pathname.startsWith("/admin");
  if (!isAdmin) return <LandingPage />;
  return (
    <Suspense
      fallback={
        <div className="grid min-h-screen place-items-center bg-[#040b16] text-sm font-semibold text-blue-200">
          جاري فتح لوحة المبيعات...
        </div>
      }
    >
      <AdminCrmPage />
    </Suspense>
  );
}
