import { createHash } from 'node:crypto'
import { limits, scanExport, scanText, suggestions, validateEntries } from '../../cli/review.mjs'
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
  project.versions.unshift({ id, bytes, createdAt, number, update, review: 'pending' })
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
  if (!Array.isArray(hashes) || hashes.length !== Math.ceil(size / limits.chunk) ||
      hashes.some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) {
    reject(400, 'Invalid upload fingerprints.', 'bad_parts', 'Use the latest OpenVR uploader and select the build again.')
  }
  let assets = false
  for (const [name] of entries) {
    if (!scanText(name)) assets = true
    else if (assets) reject(400, 'Place HTML, scripts and styles before assets in the pack.')
  }
  const fingerprint = sha(JSON.stringify([entries, hashes]))
  if (project.upload) {
    if (project.upload.author === user.id && project.upload.fingerprint === fingerprint) return null
    reject(409, 'An upload for this game is already in progress.', 'upload_busy', 'Resume the same build or discard the incomplete upload first.')
  }
  if (project.revision !== input.revision) conflict()
  checkSpace(project, size)
  updateInfo(input.update)
  const build = await reserveBuild(store, project.id, entries)
  const deployment = makeDeployment(project, build, input, now)
  deployment.uploader = user.id
  ;(project.deployments ??= []).unshift(deployment)
  project.upload = { deployment: deployment.id, author: user.id, hashes, fingerprint }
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
  const { part } = input
  const { loaded, total } = deployment
  if (!Number.isSafeInteger(part) || part < 0 || deployment.stage !== 'uploading' ||
      project.upload?.deployment !== deployment.id || part * limits.chunk > loaded) {
    reject(409, 'Unexpected upload part.', 'part_order', 'Choose the same build again to resume.')
  }
  if (bytes.length !== Math.min(total - part * limits.chunk, limits.chunk) || sha(bytes) !== project.upload.hashes[part]) {
    reject(422, 'Upload bytes did not match the selected build.', 'part_changed', 'Check that files have not changed or start a fresh deployment.')
  }
  if (part * limits.chunk < loaded) return false
  await savePart(store, deployment.releaseId, part, bytes)
  deployment.loaded += bytes.length
  return true
}

async function loadBuild(store, project, deployment) {
  const manifest = await readManifest(store, deployment.releaseId)
  if (!manifest || manifest.project !== project.id || manifest.size !== deployment.total) throw new Error('Missing upload index')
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
