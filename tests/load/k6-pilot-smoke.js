import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "30s", target: 10 },
    { duration: "1m", target: 25 },
    { duration: "30s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1200"],
  },
};

const BASE_URL = __ENV.CAMPUSLY_BASE_URL || "http://localhost:3000";
const SESSION_COOKIE = __ENV.CAMPUSLY_SESSION_COOKIE || "";

export default function pilotSmokeTest() {
  const healthRes = http.get(`${BASE_URL}/api/v1/health`);
  check(healthRes, {
    "health returns 200": (r) => r.status === 200,
    "health returns ok status": (r) => r.json("data.status") === "ok",
  });

  const loginPageRes = http.get(`${BASE_URL}/login`);
  check(loginPageRes, {
    "login page returns 200": (r) => r.status === 200,
  });

  if (SESSION_COOKIE) {
    const params = {
      headers: {
        Cookie: SESSION_COOKIE,
      },
    };

    const feedRes = http.get(`${BASE_URL}/api/v1/feed`, params);
    check(feedRes, {
      "authenticated feed returns 200": (r) => r.status === 200,
    });

    const eventsRes = http.get(`${BASE_URL}/api/v1/events`, params);
    check(eventsRes, {
      "authenticated events returns 200": (r) => r.status === 200,
    });
  }

  sleep(1);
}
