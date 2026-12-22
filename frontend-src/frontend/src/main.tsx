import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router-dom";
import "./index.css";
import App from "./App.tsx";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/sonner";
import { setOnRemoteMerged, startCloudSync } from "@/lib/gas";
import { ALL_KEYS } from "@/lib/queries";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}

// Local-first: data lives in localStorage; GAS getState is pulled on start and merged in.
setOnRemoteMerged(() => {
  for (const k of ALL_KEYS) queryClient.invalidateQueries({ queryKey: [k] });
});
startCloudSync();

// HashRouter (#/library) — refreshing any sub-page on GitHub Pages never 404s.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <App />
        <Toaster position="bottom-right" richColors closeButton />
      </HashRouter>
    </QueryClientProvider>
  </StrictMode>,
);
