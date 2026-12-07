# syntax=docker/dockerfile:1
# One image: the NestJS API serves the built SvelteKit app and talks to Postgres.
# Python never runs on the server; it runs in the visitor's browser (Pyodide in a Web Worker).

FROM node:22-bookworm-slim AS build
WORKDIR /app
# npm 10 (bundled with Node 22) can crash on these lockfiles ("Exit handler never called").
# Behind a TLS-inspecting proxy, pass its CA: docker build --secret id=ca,src=/path/ca.crt .
# It is only mounted for these steps and never stored in the image.
ENV NODE_EXTRA_CA_CERTS=/run/secrets/ca
RUN --mount=type=secret,id=ca npm install -g npm@11
COPY apps/api/package.json apps/api/package-lock.json apps/api/
COPY apps/web/package.json apps/web/package-lock.json apps/web/
RUN --mount=type=secret,id=ca npm --prefix apps/api ci && npm --prefix apps/web ci
COPY packages packages
COPY apps apps
RUN npm --prefix apps/api run build && npm --prefix apps/web run build \
 && npm --prefix apps/api prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST=/app/apps/web/build \
    EXAMPLES_DIR=/app/packages/examples
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/node_modules apps/api/node_modules
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/build apps/web/build
COPY --from=build /app/packages/examples packages/examples
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]
