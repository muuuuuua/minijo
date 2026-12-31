import React from "react";
import { DesktopPetView } from "./views/DesktopPetView";
import { StudioView } from "./views/StudioView";

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") ?? "studio";

  if (view === "pet") {
    return <DesktopPetView />;
  }
  return <StudioView />;
};

export default App;
