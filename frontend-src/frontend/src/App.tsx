import { Routes, Route } from "react-router-dom";
import AppShell from "@/components/AppShell";
import Home from "@/pages/Home";
import LessonPage from "@/pages/Lesson";
import Shadowing from "@/pages/Shadowing";
import Library from "@/pages/Library";
import SettingsPage from "@/pages/Settings";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/shadowing" element={<Shadowing />} />
        <Route path="/library" element={<Library />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Home />} />
      </Route>
      <Route path="/lesson" element={<LessonPage />} />
    </Routes>
  );
}
