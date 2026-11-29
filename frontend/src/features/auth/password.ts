export type PasswordLevel = "standard" | "strong";

export type PasswordCheck = { id: string; label: string; met: boolean };

// mirrors assertStrongPassword() in the backend's lib/security/passwordPolicy.ts
const MAX_BYTES = 72;
const SPECIAL = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;

/** Every rule for the level, with whether the password meets it. Drives both the live checklist and validation. */
export function passwordChecks(password: string, level: PasswordLevel): PasswordCheck[] {
  const checks: PasswordCheck[] = [
    { id: "length", label: "At least 8 characters", met: password.length >= 8 },
    { id: "letter", label: "A letter", met: /\p{L}/u.test(password) },
    { id: "number", label: "A number", met: /\d/.test(password) },
  ];
  if (level === "strong") {
    checks.push(
      { id: "lower", label: "A lowercase letter", met: /[a-z]/.test(password) },
      { id: "upper", label: "An uppercase letter", met: /[A-Z]/.test(password) },
      { id: "special", label: "A special character, such as ! or @", met: SPECIAL.test(password) },
    );
  }
  checks.push({
    id: "spaces",
    label: "No spaces",
    met: password.length > 0 && !/\s/.test(password),
  });
  return checks;
}

export function passwordProblem(password: string, level: PasswordLevel): string | null {
  if (new TextEncoder().encode(password).length > MAX_BYTES)
    return "Use no more than 72 characters.";
  const unmet = passwordChecks(password, level).filter((c) => !c.met);
  if (unmet.length === 0) return null;
  return `Password needs: ${unmet.map((c) => c.label.replace(/,.*$/, "").toLowerCase()).join(", ")}.`;
}
