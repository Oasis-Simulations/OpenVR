import { localMode } from './services.js'

export const games = [
  {
    title: 'OpenVR Tactical', genre: 'Shooter', by: 'OpenVR', id: 'tactical', url: '/tactical/',
    summary: 'Face an opposing squad in the dockyard or in your own room. First to 15 wins.',
    how: 'Choose In my room for mixed reality or Enter VR for the dockyard. Point with your right hand and pull the trigger to fire. Throw a flash or hold out your palm to blind rivals.',
  },
  {
    title: 'Snowboard Pro XR', genre: 'Sports', by: 'DreamGoal', id: 'snow',
    url: 'https://voxelmafia.github.io/Snowboard-Pro-XR/',
    summary: 'Carve through fresh powder and find your line down the mountain.',
    how: 'Launch the game in Quest Browser. Lean into your turns to steer.',
  },
  {
    title: 'The Escape Artist', genre: 'Puzzle', by: 'Paradowski Creative', id: 'escape',
    url: 'https://esc.art/',
    summary: 'Step into a surreal art studio and piece together a way out.',
    how: 'Open the game on your headset. Look closely at the artwork and use your controllers to investigate the studio.',
  },
  {
    title: 'Last Light', genre: 'Racing', by: 'NXT WebXR', id: 'last-light',
    url: 'https://www.nxtwebxr.com/lastlight/',
    summary: 'Race a longboard down winding mountain roads to reach the fjord before sunset.',
    how: 'Open in Quest Browser. Play seated and lean to steer around the bends.',
  },
  {
    title: 'Cats vs. Dogs', genre: 'Shooter', by: '@bloo', id: 'cats',
    url: 'https://opengame.io/@bloo/cats-vs-dogs', port: true,
    summary: 'Pick a side and take the neighborhood in a battle between cats and dogs.',
    how: localMode ? 'Open the original game on OpenGame to play in your browser. This version does not include VR.' :
      'This game runs on your computer and streams to your Quest. Pair them, then choose Play now, Play as guest and Play locally. Use the right trigger to click through the game menus.',
  },
  {
    title: 'Planets by Earth', genre: 'Exploration', by: 'Kodub', id: 'planets',
    url: 'https://kodub.itch.io/planets-by-earth',
    summary: 'See how the planets would fill our sky if they were as close as the Moon.',
    how: 'Launch the experience on itch.io from Quest Browser and select VR inside the viewer.',
  },
  {
    title: 'Project Flowerbed', genre: 'Exploration', by: 'Meta', id: 'flowerbed',
    url: 'https://meta-quest.github.io/ProjectFlowerbed/',
    summary: 'Plant a quiet garden of your own and watch it grow around you.',
    how: 'Open the garden in Quest Browser and follow the planting tutorial.',
  },
  {
    title: 'VR Drones Racing', genre: 'Racing', by: 'VR Drones Racing', id: 'racing',
    url: 'https://vrdronesracing.com/',
    summary: 'Fly through a series of tight gates and chase a faster lap.',
    how: 'Open the course in Quest Browser and follow the flight controls in the game.',
  },
]

export const art = game => '/assets/' + game.id + '-cover.webp'
export const mode = game => !game.port ? 'WebXR' : localMode ? 'Browser' : 'Computer + Quest'
