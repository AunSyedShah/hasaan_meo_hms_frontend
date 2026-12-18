# LuxuryStay frontend

LuxuryStay is a React guest booking portal and staff workspace backed by the Express HMS API. It uses React Router for navigation, Zustand for the session, Axios for JSON requests, and Formik for account forms.

## Local development

1. Start MongoDB and the API using the [backend setup](../hms_backend/README.md). Sign in as the seeded administrator. Create an active hotel under **Staff workspace → Hotels**, then add a room type and a room under **Room inventory**. Assign the hotel to staff accounts that should receive its operational notifications.
2. In this folder, run `bun run dev` and open the URL Vite prints.
3. Run `bun run lint` and `bun run build` to check and build the frontend.

Vite proxies `/api` to `http://127.0.0.1:3000` in development. Set `HMS_API_TARGET` when the local API uses another address. For a separate frontend deployment, set `VITE_API_URL` to the API base URL, including its `/api` path, before building. Configure the web host to serve `index.html` for client-side routes such as `/stays`.

## Workflows

- Guests can book and cancel stays, manage profiles and privacy choices, request services, report room issues, view invoices, and submit feedback after checkout.
- Signed-in customers can use **Guest assistant** to look for rooms, review a booking preview, and confirm a stay. Configure `DEEPSEEK_API_KEY` in the backend environment to enable replies. Browser regression tests use a local provider fixture.
- Staff can manage reservations, room inventory, housekeeping, maintenance, services, guests, invoices, feedback, reports, and pricing when their permissions allow it. Room status changes and notifications use authenticated server-sent events.
- Administrators can manage hotels, staff accounts, roles, and permissions, and publish or withdraw public advance maintenance notices. Hotel settings cover check-in and checkout times, policies, and taxes.
- Reception can generate a walk-in portal ID and temporary password when creating a guest or from the guest directory. Print the credentials for the guest. Guests can sign in with that ID and must set a new password before using their stay. A lost or expired printout can be reissued before the guest sets a permanent password.

## Deployment dependencies

The backend provides a simulated room-key workflow and a local invoice mail inbox. Physical keys and external email use property-specific adapters. A production deployment needs HTTPS for the frontend and API, support for streaming through the reverse proxy, deployment monitoring, and a scheduled database backup process. See the [backend configuration](../hms_backend/README.md).

## Release checks

Install dependencies in both HMS folders and make `mongod` and `mongosh` available on PATH. The checks start their own MongoDB replica set on loopback and build into a temporary directory. They use the sibling `hms_backend` checkout.

- `bun run test:browser` runs the Chrome regression checks, guest chat booking and preview recovery, keyboard interactions, 640 CSS pixel reflow, and axe on seven screens. Set `HMS_BROWSERS=chrome,msedge,firefox` to run all three when Chrome and Edge are installed. Install the test Firefox build with `bunx playwright install firefox`.
- `bun run test:deployment` needs OpenSSL on PATH or an explicit `OPENSSL_BIN` path. It checks trusted loopback HTTPS with a disposable certificate, SPA routing, live events, API restart recovery, and the 2-second p95 target for mixed requests at concurrency 200.

The deployment check exercises a local test proxy. The production proxy and its certificate need verification in the deployed environment. The axe checks complement manual screen-reader testing.
