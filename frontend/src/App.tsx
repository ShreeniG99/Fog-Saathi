import { usePath } from "./lib/router.ts";
import { Home } from "./screens/Home.tsx";
import { Join } from "./screens/Join.tsx";
import { RideScreen } from "./screens/Ride.tsx";

export function App() {
  const path = usePath();
  const join = path.match(/^\/join\/([\w.-]+)$/);
  if (join) return <Join code={join[1]} />;
  const ride = path.match(/^\/ride\/([\w-]+)$/);
  if (ride) return <RideScreen key={ride[1]} tripId={ride[1]} />;
  return <Home />;
}
