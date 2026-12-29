import dns from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'

// Local, shared, documentation, benchmark, multicast and reserved IPv4 space.
const special = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) special.addSubnet(address, prefix)

// Limit IPv6 to global unicast, excluding protocol, documentation and 6to4 ranges.
const unicast = new BlockList()
unicast.addSubnet('2000::', 3, 'ipv6')
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
]) special.addSubnet(address, prefix, 'ipv6')

function isPublic(address) {
  if (isIP(address) === 4) return !special.check(address)
  return isIP(address) === 6 && unicast.check(address, 'ipv6') && !special.check(address, 'ipv6')
}

// Check the initial link only. Chromium separately resolves and loads the game.
export async function publicGameURL(input) {
  const url = typeof input === 'string' && URL.parse(input)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw Error('Paste a public HTTPS game link without credentials or a custom port.')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const local = 'Choose a public game link. Local and reserved addresses are unavailable.'
  if (isIP(host)) {
    if (!isPublic(host)) throw Error(local)
  } else {
    if (!host.replace(/\.$/, '').includes('.') || /\.(localhost|local|home\.arpa)\.?$/.test(host)) throw Error(local)
    const records = await dns.lookup(host, { all: true }).catch(() => [])
    if (!records.length) throw Error('Could not resolve the game address. Check the link and your connection.')
    if (!records.every(record => isPublic(record.address))) throw Error(local)
  }
  return url.href
}
