import "reflect-metadata";
import "dotenv/config";

import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import cliDataSource from "../../src/database/cli-data-source";
import { hashPassword } from "../../src/lib/security/crypto";
import { assertStrongPassword } from "../../src/lib/security/passwordPolicy";
import { normalizeGhanaPhone } from "../../src/lib/phone/ghanaPhone";
import { EMAIL_RE } from "../../src/lib/validation/validator";
import { seedAccessControl } from "./seed-access-control";

/**
 * Creates the FIRST ChooLink super administrator. Run once after the migrations:  npm run seed:admin
 * Further administrators are invited through the API (POST /admin/admins). Administrators sign in with email + password.
 */
/**
 * Reads a password in raw mode, echoing "*" per character.
 * Backspace only erases typed characters, never the prompt label.
 * Must be called when no readline interface is attached to stdin.
 */
function askHidden(question: string): Promise<string> {
    return new Promise((resolve) => {
        output.write(question);
        input.resume();
        input.setRawMode?.(true);
        let value = "";

        const finish = () => {
            input.setRawMode?.(false);
            input.pause();
            input.removeListener("data", onData);
            output.write("\n");
        };

        const onData = (chunk: Buffer) => {
            const str = chunk.toString("utf8");

            // Ignore escape sequences (arrow keys, delete, etc.)
            if (str.startsWith("\u001b")) return;

            // Iterate per character so pasted text is handled too
            for (const c of str) {
                if (c === "\n" || c === "\r" || c === "\u0004") {
                    finish();
                    resolve(value);
                    return;
                } else if (c === "\u0003") {
                    finish();
                    process.exit(1);
                } else if (c === "\u007f" || c === "\b") {
                    if (value.length > 0) {
                        value = value.slice(0, -1);
                        output.write("\b \b"); // erase one asterisk only
                    }
                } else if (c >= " ") {
                    value += c;
                    output.write("*");
                }
            }
        };

        input.on("data", onData);
    });
}

async function askPasswordWithConfirm(): Promise<string> {
    while (true) {
        const password = await askHidden("Password: ");
        if (!password) {
            console.log("Password cannot be empty. Try again.\n");
            continue;
        }

        const confirm = await askHidden("Confirm password: ");
        if (password !== confirm) {
            console.log("Passwords do not match. Please re-enter.\n");
            continue;
        }

        return password;
    }
}

async function main() {
    console.log("=== Create the first ChooLink super administrator ===\n");

    const rl = readline.createInterface({ input, output });
    const email = (await rl.question("Email: ")).trim().toLowerCase();
    const firstName = (await rl.question("First name: ")).trim();
    const lastName = (await rl.question("Last name: ")).trim();
    const phoneRaw = (await rl.question("Phone (optional, e.g. 0241234567): ")).trim();
    rl.close(); // close readline BEFORE the hidden prompt so it stops handling keystrokes

    if (!EMAIL_RE.test(email)) throw new Error("A valid email is required.");
    if (!firstName || !lastName) throw new Error("First name and last name are required.");
    const phone = phoneRaw ? normalizeGhanaPhone(phoneRaw) : null;
    if (phoneRaw && !phone) throw new Error("That is not a valid Ghana phone number.");

    const password = await askPasswordWithConfirm();
    assertStrongPassword(password, "password", "strong");

    const ds = await cliDataSource.initialize();
    try {
        await seedAccessControl(ds); // make sure the system roles/permissions exist
        await ds.transaction(async (m) => {
            const existing = (await m.query(`SELECT 1 FROM users WHERE (email = $1 OR ($2::text IS NOT NULL AND phone = $2)) AND deleted_at IS NULL`, [email, phone])) as unknown[];
            if (existing.length) throw new Error(`A user with this email or phone already exists.`);
            const user = (await m.query(
                `INSERT INTO users (first_name, last_name, email, email_verified_at, phone, phone_verified_at, password_hash, status) VALUES ($1,$2,$3,now(),$4,$5,$6,'ACTIVE') RETURNING id`,
                [firstName, lastName, email, phone, phone ? new Date() : null, await hashPassword(password)])) as { id: string }[];
            await m.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = 'SUPER_ADMIN'`, [user[0].id]);
            console.log(`\n✅ Super administrator created: ${email}`);
        });
    } finally {
        await ds.destroy();
    }
}

main().catch((err) => {
    console.error("\n❌ Failed:", err.message ?? err);
    process.exit(1);
});
