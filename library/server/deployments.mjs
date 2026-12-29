import { createHash } from 'node:crypto'
import { limits, scanExport, scanText, suggestions, validateEntries } from '../../cli/review.mjs'
import { saveArchivePart, validHashes } from './archive.mjs'
import { libraryHost, newId, openRange, readManifest, reserveBuild, savePart } from './releases.mjs'

export class ProjectError extends Error {
  constructor(status, message, code, fix) { super(message); this.status = status; this.code = code; this.fix = fix }
}
export function reject(...args) { throw new ProjectError(...args) }
export const conflict = () => reject(409, 'This project has changed. Refresh your projects and try again.', 'stale_revision')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const base = 'https://' + libraryHost + '/#'
const trim = (s, size) => typeof s === 'string' ? s.trim().slice(0, size) : ''
export function updateInfo(input, prior = {}) {
  const type = input?.type || prior.type || 'patch'
  if (!['major', 'minor', 'patch'].includes(type)) reject(400, 'Choose a major, minor or patch release.')
  return { type, title: trim(input?.title ?? prior.title, 100), notes: trim(input?.notes ?? prior.notes, 4000) }
}
function releaseNumber(versions, type) {
  const previous = versions[0]?.number
  if (!previous) return '1.0.0'
  const [major, minor, patch] = previous.split('.').map(Number)
  if (type === 'major') return major + 1 + '.0.0'
  if (type === 'minor') return major + '.' + (minor + 1) + '.0'
  return major + '.' + minor + '.' + (patch + 1)
}
export function checkSpace(project, bytes) {
  if (project.versions.length >= limits.versions) {
    reject(409, 'This game has 12 releases.', 'release_limit', 'Remove an older release before uploading.')
  }
  if (project.versions.reduce((n, v) => n + v.bytes, bytes) > limits.projectBytes) {
    reject(413, 'Your releases exceed 12 GB for this game.', 'project_size', 'Remove an older release or reduce asset sizes.')
  }
}

// One authoritative object per project.
export const path = id => 'projects/v1/records/' + id + '.json'

function makeDeployment(project, build, input, now) {
  const id = newId()
  const details = { ...suggestions(project), ...suggestions(input.metadata) }
  return {
    id, releaseId: build.id, projectId: project.id, createdAt: new Date(now()).toISOString(),
    trackingUrl: base + 'deployment/' + id, stage: 'uploading', loaded: 0, total: build.size,
    review: 'pending', validation: [], findings: [], details, update: updateInfo(input.update),
  }
}
function preview(project, deployment) {
  const { releaseId: id, createdAt, total: bytes, update } = deployment
  const number = releaseNumber(project.versions, update.type)
  project.versions.unshift({ id, bytes, ...(deployment.archiveBytes && { archiveBytes: deployment.archiveBytes }),
    createdAt, number, update, review: 'pending' })
  deployment.stage = 'preview'
  deployment.previewUrl = base + 'preview/' + deployment.id
}
function verdict(project, deployment, report) {
  const version = project.versions.find(v => v.id === deployment.releaseId)
  if (!version) reject(404, 'Build not found.')
  version.webxr = deployment.webxr = report.webxr
  version.review = deployment.review = report.valid ? 'passed' : 'failed'
  deployment.stage = report.valid ? 'ready' : 'failed'
  deployment.findings = report.findings
  deployment.validation = [...new Set([...deployment.validation, ...report.checks])]
  // Server-generated defaults are suggestions only. Never write project
  // metadata as a side effect of an upload or a review.
  deployment.details = { ...report.details, ...deployment.details }
}
export function recordLegacy(project, build, report, now) {
  const deployment = makeDeployment(project, build, {}, now)
  deployment.loaded = build.size
  ;(project.deployments ??= []).unshift(deployment)
  preview(project, deployment)
  verdict(project, deployment, report)
}
export function scanFiles(files) {
  const entries = Object.entries(files).map(([name, data]) => [name, data.length])
  validateEntries(entries)
  const scan = scanExport(entries)
  for (const [path, bytes] of Object.entries(files)) if (scanText(path)) scan.inspect(path, Buffer.from(bytes).toString('utf8'))
  return scan.result()
}

// Parts are immutable and their lengths and digests are checked on arrival.
// Store the upload cursor on the same ACL-protected object as the deployment.
// An interrupted write can be retried without an unverified client offset.
export async function begin(store, project, user, input, now) {
  const { entries, hashes } = input
  const size = validateEntries(entries)
  if (!validHashes(hashes, size)) {
    reject(400, 'Invalid upload fingerprints.', 'bad_parts', 'Use the latest OpenVR uploader and select the build again.')
  }
  let assets = false
  for (const [name] of entries) {
    if (!scanText(name)) assets = true
    else if (assets) reject(400, 'Place HTML, scripts and styles before assets in the pack.')
  }
  let archive
  if (input.archive !== undefined) {
    const bytes = input.archive?.bytes
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > limits.zip) {
      reject(413, 'The original ZIP must be between 1 byte and 4 GB.', 'zip_size', 'Choose a smaller ZIP or upload a built folder instead.')
    }
    if (!validHashes(input.archive.hashes, bytes)) reject(400, 'Invalid ZIP fingerprints.', 'bad_archive_parts')
    // Only these fields are stored. No client-supplied storage paths or keys.
    archive = { bytes, hashes: input.archive.hashes }
  }
  const fingerprint = sha(JSON.stringify(archive ? [entries, hashes, archive] : [entries, hashes]))
  if (project.upload) {
    if (project.upload.author === user.id && project.upload.fingerprint === fingerprint) return null
    reject(409, 'An upload for this game is already in progress.', 'upload_busy', 'Resume the same build or discard the incomplete upload first.')
  }
  if (project.revision !== input.revision) conflict()
  checkSpace(project, size + (archive?.bytes || 0))
  updateInfo(input.update)
  const build = await reserveBuild(store, project.id, entries, archive)
  const deployment = makeDeployment(project, build, input, now)
  if (archive) {
    deployment.archiveBytes = archive.bytes
    deployment.total += archive.bytes
  }
  deployment.uploader = user.id
  ;(project.deployments ??= []).unshift(deployment)
  project.upload = { deployment: deployment.id, author: user.id, hashes, fingerprint,
    ...(archive && { archiveHashes: archive.hashes }) }
  return build
}

export function inProgress(project, user, input) {
  const found = project.deployments?.find(d => d.id === input.deployment)
  if (!found) reject(404, 'Deployment not found.')
  if (project.upload?.deployment === found.id && project.upload.author !== user.id && project.owner !== user.id) {
    reject(403, 'Only the uploader or owner can complete this deployment.')
  }
  return found
}

export async function receive(store, project, user, input, bytes) {
  const deployment = inProgress(project, user, input)
  const { part, archive } = input
  const { loaded, total, archiveBytes = 0 } = deployment
  const playable = total - archiveBytes
  const offset = (archive ? playable : 0) + part * limits.chunk
  const length = archive ? archiveBytes : playable
  const expected = archive ? project.upload?.archiveHashes : project.upload?.hashes
  if (!Number.isSafeInteger(part) || part < 0 || deployment.stage !== 'uploading' ||
      project.upload?.deployment !== deployment.id || !expected || part >= expected.length || offset > loaded) {
    reject(409, 'Unexpected upload part.', 'part_order', 'Choose the same build again to resume.')
  }
  if (bytes.length !== Math.min(length - part * limits.chunk, limits.chunk) || sha(bytes) !== expected[part]) {
    reject(422, 'Upload bytes did not match the selected build.', 'part_changed', 'Check that files have not changed or start a fresh deployment.')
  }
  if (offset < loaded) return false
  if (archive) await saveArchivePart(store, deployment.releaseId, part, bytes)
  else await savePart(store, deployment.releaseId, part, bytes)
  deployment.loaded += bytes.length
  return true
}

async function loadBuild(store, project, deployment) {
  const manifest = await readManifest(store, deployment.releaseId)
  if (!manifest || manifest.project !== project.id || (manifest.archiveBytes || 0) !== (deployment.archiveBytes || 0) ||
      manifest.size + (deployment.archiveBytes || 0) !== deployment.total) throw new Error('Missing upload index')
  const entries = Array.from(manifest.files, ([name, part]) => [name, part.length])
  if (validateEntries(entries) !== manifest.size) throw new Error('Invalid upload index')
  return { manifest, entries }
}
async function review(store, project, deployment) {
  const { manifest, entries } = await loadBuild(store, project, deployment)
  const scan = scanExport(entries)
  if (manifest.chunk) {
    // The server required all code to be contiguous at begin. Never load
    // the entire game, even for a 5 GB export.
    const textSize = entries.reduce((sum, [path, size]) => sum + (scanText(path) ? size : 0), 0)
    const stream = await openRange(store, deployment.releaseId, manifest, 0, textSize)
    const bytes = Buffer.from(await new Response(stream).arrayBuffer())
    if (bytes.length !== textSize) throw new Error('Missing review data')
    for (const [path, {start, length}] of manifest.files) {
      if (scanText(path)) scan.inspect(path, bytes.toString('utf8', start, start + length))
    }
  } else {
    const stream = await openRange(store, deployment.releaseId, manifest, 0, manifest.size)
    const bytes = Buffer.from(await new Response(stream).arrayBuffer())
    if (bytes.length !== manifest.size) throw new Error('Missing legacy pack')
    for (const [path, {start, length}] of manifest.files) {
      if (scanText(path)) scan.inspect(path, bytes.toString('utf8', start, start + length))
    }
  }
  verdict(project, deployment, scan.result())
}

export async function advance(store, project, user, input) {
  const deployment = inProgress(project, user, input)
  if (input.stage !== deployment.stage || project.upload?.deployment !== deployment.id) return false
  switch (deployment.stage) {
    case 'uploading':
      if (deployment.loaded !== deployment.total) reject(409, 'Upload incomplete.', 'upload_incomplete', 'Select the same build to resume.')
      deployment.stage = 'checking'
      deployment.validation.push('All upload parts verified')
      if (deployment.archiveBytes) deployment.validation.push('Original ZIP verified and retained privately')
      break
    case 'checking': {
      const { entries } = await loadBuild(store, project, deployment)
      deployment.validation.push(entries.length + ' files verified against the stored manifest')
      preview(project, deployment)
      break
    }
    case 'preview': deployment.stage = 'reviewing'; break
    case 'reviewing':
      await review(store, project, deployment)
      delete project.upload
      break
    default: return false
  }
  return true
}
export async function resubmit(store, project, version) {
  const deployment = project.deployments?.find(d => d.releaseId === version)
  if (!deployment) reject(404, 'Deployment not found.')
  if (deployment.review === 'pending') reject(409, 'This upload is still processing. Resume it before submitting.')
  if (deployment.review === 'failed') await review(store, project, deployment)
}
