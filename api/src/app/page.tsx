/** The API has no UI; the PWA lives in the separate frontend project. */
export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>ChooLink API</h1>
      <p>This service exposes the REST API under <code>/api/v1</code>. See <code>/api/v1/health</code> for status.</p>
    </main>
  );
}
