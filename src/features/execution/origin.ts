import type { Attempt } from "../../workspace";
import { manualPages, sourcePages } from "./adapters";
export function origin(a: Attempt) {
  if (a.source === "manual") {
    const category = a.category || "Manual Testing";
    return manualPages.get(category) ?? category;
  }
  return a.source === "http"
    ? "HTTP Client"
    : (sourcePages.get(a.source) ?? a.source);
}
