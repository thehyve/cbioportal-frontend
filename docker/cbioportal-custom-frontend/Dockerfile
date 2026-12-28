# cBioPortal backend image with the frontend replaced by a build of this repo.
#
# The backend serves the frontend as static files from /cbioportal-webapp
# (reactapp/, common/, images/). This image overlays them with the contents of
# dist/ from `pnpm run build`, so the backend does not need to be rebuilt.
# dist/index.html must be removed before building: the backend renders its own
# index page, the same reason it excludes index.html when unpacking the
# frontend jar.
#
# Build from the root of the repo after `pnpm run build`:
#   docker build -f docker/cbioportal-custom-frontend/Dockerfile \
#     --build-arg BASE_IMAGE=cbioportal/cbioportal:7.2.10 -t my-cbioportal .
ARG BASE_IMAGE=cbioportal/cbioportal:7.2.10
FROM ${BASE_IMAGE}

# Chunk file names contain content hashes, so remove the old bundle instead of
# leaving unused chunks behind.
RUN rm -rf /cbioportal-webapp/reactapp
COPY dist/ /cbioportal-webapp/
