import { redirect } from "next/navigation";

// Einstieg führt direkt in den ersten Tab. Navigation läuft über die Bottom-Nav.
export default function Home() {
  redirect("/tippen");
}
