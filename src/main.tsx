import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Feudal3dPage from "./Feudal3dPage";
import "./standalone.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Feudal3dPage />
  </StrictMode>,
);
