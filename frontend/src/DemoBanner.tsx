import { Link } from "react-router";

// Above a visitor's Demo: its changes aren't saved, and signing in shows the household's own.
export function DemoBanner({ children }: { children: string }) {
  return (
    <div className="demo-banner">
      <div>
        <p>
          <strong>Demo — changes aren’t saved</strong>
        </p>
        <p>{children}</p>
      </div>
      <Link to="/sign-in" className="button">
        Sign in
      </Link>
    </div>
  );
}
