import http from "k6/http";
import { check } from "k6";
export const options = { vus: 1, iterations: 5 };
export default function () {
  check(http.get(__ENV.FIXTURE), {
    Checkout: (response) => response.status === 200,
  });
}
export function handleSummary(data) {
  return { stdout: JSON.stringify(data) };
}
