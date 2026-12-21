# How to run

Everything except the mobile app is dockerized and can be started with a single command.

## Prerequisites

Before starting the environment for the first time, create two sets of certificates: the TLS
certificate the API and the auth server serve HTTPS with, and the auth server signing certificates.

**Windows (PowerShell):**

```powershell
dotnet dev-certs https --clean
dotnet dev-certs https -ep $env:USERPROFILE\.aspnet\https\aspnetapp.pfx -p 2918379123298173918273861
dotnet dev-certs https --trust
tools/generateAuthSigningCert.ps1
```

**Linux / macOS (bash, needs `openssl`; `jq` only to update `appsettings.Local.json`):**

```bash
tools/generateDevCertificate.sh      # ~/.aspnet/https/aspnetapp.pfx, readable by the containers
tools/generateAuthSigningCert.sh     # same as the PowerShell script
```

The signing script asks for a password that protects the generated certificates. It writes the
certificates and their passwords to `.env.authserver-certs` (used by Docker Compose) and updates
`src/authserver/appsettings.Local.json` when that file exists.

> Re-run with `-Force` (PowerShell) or `--force` (bash) to regenerate existing certificates.

Docker Compose mounts the TLS certificate from `%USERPROFILE%\.aspnet\https\aspnetapp.pfx` on
Windows and `~/.aspnet/https/aspnetapp.pfx` elsewhere; set `DEV_HTTPS_CERT` to use another file.

On Linux the browser must also resolve `host.docker.internal` (thumbnail and video URLs from the
local API use it; Docker Desktop adds it on Windows and macOS):

```bash
echo '127.0.0.1 host.docker.internal' | sudo tee -a /etc/hosts
```

## Start the environment

Run:
```powershell
docker compose -f local_environment.dockercompose.yaml up
```

This will start:
- Database (PostgreSQL)
- Blob Storage (Azurite)
- Auth Server (OpenIddict)
- API
- Frontend (SPA)
- Converter service
- Initializer (seeds data)

### Check Initialization
Check logs of the Initializer container to ensure data is ready:
`docker logs tbdanceInitializer`

When you see "Data initialized", the application is ready to use.

## Try to login

Once the environment is up, you can access the frontend at `http://localhost:3000`.

Test credentials:
- **Login:** testemail@email.com — **Password:** 1234 (full access: all groups and events)
- **Login:** testemail2@email.com — **Password:** 1234 (limited access: only the "Środy 18:00" group)

## Get a token via REST (dev only)

In local development the auth server enables the OAuth2 password grant, so you can obtain a
user token with a single REST call (no browser login). This is gated by
`AuthServer:AllowWeakPasswords=true` and is **never** enabled outside development.

```bash
curl -k -X POST https://localhost:7259/connect/token \
  -d grant_type=password -d client_id=tbdancedancehttpclient \
  -d username=testemail@email.com -d password=1234 \
  -d "scope=openid profile tbdancedanceapi.read"
```

The response JSON contains `access_token`. Send it to the API as a bearer token:
`Authorization: Bearer <access_token>`. A ready-to-run sample lives in
`src/backend/Application/httpRequests/token.http`.

## Video upload mode (`Upload:Mode`)

By default clients (web and mobile) upload the original video file straight to Blob Storage with a
SAS URL that the API issues (`POST /api/videos/upload`, `GET /api/videos/upload/{videoId}`). Where
clients cannot reach Blob Storage but the API can, switch the API to relay uploads:

| Setting (env var) | Default | Meaning |
|---|---|---|
| `Upload:Mode` (`Upload__Mode`) | `Direct` | `Direct`: the upload URL is a SAS URL. `ProxyThroughApi`: the upload URL points at the API, which writes what it receives to Blob Storage. |
| `Upload:PublicBaseUrl` (`Upload__PublicBaseUrl`) | empty | Public address of the API used in proxy upload URLs, e.g. `https://api.example.com`. Empty: the scheme and host of the request asking for the URL. Set it behind a reverse proxy that changes them. |
| `Upload:MaxProxyRequestBodyBytes` | 4000 MiB | Largest body of one proxied request. Clients send 4 MB blocks. |

Set them as environment variables or in `appsettings.<Environment>.json`. Not in `appsettings.json`:
`Program.cs` adds that file again after the environment variables, so its values would win.

In `ProxyThroughApi` mode the API returns `https://<api>/api/videos/upload/proxy/<token>` in the
same `sas` field. That URL answers the part of the Blob REST API the clients' Azure SDK uses (Put
Block, Put Block List, Put Blob, Get Block List, Get Blob Properties), so the web and mobile apps
upload to it unchanged, with progress per block and resumable uploads. The request bodies are
streamed to Blob Storage, never held in memory whole. The token replaces the SAS signature: it names
the video and the uploader, expires with the URL, and is signed with ASP.NET Core Data Protection.
API instances behind one address must share the Data Protection key ring, and it must survive
restarts (the compose file keeps it in the `dataProtectionKeys` volume), otherwise open upload URLs
stop working and clients have to ask for new ones. Any reverse proxy in front of the API must
accept request bodies of at least 4 MB (e.g. nginx `client_max_body_size`). After the upload the
process is the same in both modes: the converter picks up the video once its blob is committed.

## Mobile App

The mobile app is not included in the docker-compose environment. To run it, you need to open the solution in an IDE (like Rider or Visual Studio) and run the `TB.DanceDance.Mobile` project targeting your desired platform (Android, iOS, etc.).

Android builds need the .NET 11 SDK with the `maui` workload, JDK 21+ and the Android API 37 platform. To install missing Android SDK parts:

```powershell
dotnet build ./src/mobile/TB.DanceDance.Mobile/ -t:InstallAndroidDependencies -f net11.0-android -p:AcceptAndroidSDKLicenses=True
```

Ensure the docker environment is running so the mobile app can connect to the API.

## Publishing Docker images

Images are not published from GitHub Actions. To publish them to the homelab registry, log in once
and run the script from the repository root:

```powershell
docker login registry.home.tomb.my.id
.	ools\publishImages.ps1
```

It pushes `tbdancedance/{api,authserver,converter,web}`. A release tag on HEAD (`v1.2.0`) gives
`1.2.0`, `1.2` and `latest` (a pre-release only its full version), an open pull request gives
`alpha-pr-<number>-<sha>`, anything else `alpha-<sha>`.
Use `-Services`, `-Tag` or `-SkipPush` to narrow what it does.
