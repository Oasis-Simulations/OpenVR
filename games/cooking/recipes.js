// The book describes real kitchen time. The model uses a faster kitchen clock.
export const CLOCK_RATES = [12, 4, 1]
export const clockLabel = (rate) => (rate === 1 ? 'Real time' : rate + '× speed')
export const OVEN_SETTINGS = [0, 160, 180, 200, 220]
export const HEAT = ['Off', 'Low', 'Medium', 'High']
export const RECIPES = [
  {
    id: 'caprese',
    title: 'Caprese Salad',
    level: 'Beginner',
    time: '10 min',
    intro: 0,
    skill: 'Knife skills & plating',
    color: '#e66634',
    ingredients: [
      ['tomato', '1 ripe tomato · 160 g'],
      ['mozzarella', '100 g fresh mozzarella'],
      ['basil', '6 fresh basil leaves'],
      ['oil', '1 tbsp extra-virgin olive oil'],
      ['salt', '1 pinch flaky sea salt'],
    ],
    chapters: [
      [
        'Prepare the tomato',
        'Rinse and dry a ripe tomato from the prep rail. Remove the stem. Curl your fingertips back and cut rounds about 6 mm thick.',
      ],
      [
        'Slice the mozzarella',
        'Drain and blot the mozzarella. Draw a sharp knife gently through it to match the 6 mm tomato slices.',
      ],
      [
        'Arrange the slices',
        'On a clean plate, alternate four tomato and four mozzarella rounds. Overlap them slightly so each bite has both.',
      ],
      [
        'Add fresh basil',
        'Rinse and dry the basil. Tear large leaves by hand and scatter the basil over the slices.',
      ],
      [
        'Dress the salad',
        'Drizzle with 1 tbsp (15 ml) of oil. Add a pinch of flaky sea salt just before serving. Salt draws juice from the tomato.',
      ],
      ['Serve the salad', 'Take the plate to the serving counter and ring the bell for Chef Lucia.'],
    ],
  },
  {
    id: 'eggs',
    title: 'Herb Scramble',
    level: 'Beginner',
    time: '10 min',
    intro: 4,
    skill: 'Whisking & gentle heat',
    color: '#e2a236',
    ingredients: [
      ['chives', '1 tbsp chopped chives'],
      ['eggs', '3 large eggs, shells intact'],
      ['salt', '1 pinch sea salt'],
      ['butter', '1 tbsp unsalted butter · 14 g'],
    ],
    chapters: [
      [
        'Chop the chives',
        'Rinse and dry the chives. Bundle the stems and cut across them into thin rings. Set 1 tbsp aside, away from raw egg.',
      ],
      [
        'Crack three eggs',
        'In the game, tap each egg on the bowl rim and lift. After all three, wash your hands with soap and water for 20 seconds.',
      ],
      [
        'Beat with salt',
        'Add a pinch of salt. Whisk until evenly yellow with no white streaks, then wash the whisk in hot, soapy water.',
      ],
      [
        'Melt the butter',
        'Warm a small nonstick skillet (20 cm) on low. Melt 1 tbsp butter to coat the bottom. It should foam gently and stay pale.',
      ],
      [
        'Fold over low heat',
        'Pour in the eggs. As each layer sets, sweep the spatula across the bottom and fold inward. Cook 2–4 minutes until firm with no liquid egg.',
      ],
      [
        'Plate and garnish',
        'Turn off the burner. Wash the spatula in hot, soapy water before using it to lift the eggs onto a clean plate. Sprinkle with chives.',
      ],
      ['Serve warm', 'Bring the plate to the counter and ring the service bell.'],
    ],
  },
  {
    id: 'soup',
    title: 'Tomato Basil Soup',
    level: 'Intermediate',
    time: '35 min',
    intro: 7,
    skill: 'Sautéing & simmering',
    color: '#be402c',
    ingredients: [
      ['onion', '½ red onion, peeled · 60 g'],
      ['garlic', '1 peeled garlic clove'],
      ['tomato', '2 ripe tomatoes · 320 g total'],
      ['stoveOil', '1 tbsp olive oil · 15 ml'],
      ['stoveSalt', '1 pinch sea salt'],
      ['stock', '250 ml vegetable stock'],
      ['basil', '6 fresh basil leaves'],
    ],
    chapters: [
      [
        'Prepare the vegetables',
        'Dice the onion flat side down. Mince the garlic. Rinse and chop both tomatoes into 1 cm pieces, saving the juice. Keep the piles separate.',
      ],
      [
        'Soften the onion',
        'Warm 1 tbsp oil in the pot over medium heat. Add onion and a pinch of salt. Stir often for 4–5 minutes until soft and translucent.',
      ],
      [
        'Cook the garlic',
        'Stir the garlic into the soft onion for about 30 seconds, just until fragrant. Keep it moving so it stays pale.',
      ],
      [
        'Add the tomatoes',
        'Add the chopped tomatoes and juice. Stir and crush a few chunks with the spoon. Cook until juices pool, about 3 minutes.',
      ],
      [
        'Bring to a boil',
        'Pour in 250 ml of stock. Turn to high and watch for large bubbles breaking continuously across the surface.',
      ],
      [
        'Simmer gently',
        'Turn to low. Simmer uncovered for 12 minutes with small, steady bubbles. Sweep the bottom every few minutes as the tomato chunks soften.',
      ],
      [
        'Finish off heat',
        'Switch off the heat. Use dry mitts to move the pot to a cool rear burner. Rinse and dry the basil, then tear it into the soup and stir.',
      ],
      [
        'Ladle into a bowl',
        'Dip the ladle below the surface. Carry it level and tip it gently into the center of the bowl. Serve two ladlefuls.',
      ],
      ['Serve the soup', 'Set the bowl on the serving counter and ring the bell.'],
    ],
  },
  {
    id: 'steak',
    title: 'Butter-Basted Steak',
    level: 'Advanced',
    time: '20 min',
    intro: 10,
    skill: 'Searing, basting & resting',
    color: '#9a5038',
    ingredients: [
      ['steak', '1 boneless strip steak · 340 g'],
      ['stoveSalt', '½ tsp sea salt'],
      ['pepper', '¼ tsp black pepper'],
      ['searOil', '1 tbsp refined sunflower oil'],
      ['butter', '2 tbsp butter · 28 g'],
      ['garlic', '2 peeled garlic cloves'],
      ['rosemary', '1 fresh rosemary sprig'],
    ],
    chapters: [
      [
        'Prepare the aromatics',
        'Crush both cloves with the flat of the knife, edge facing away. Rinse and dry the rosemary well to limit spatter.',
      ],
      [
        'Dry and season',
        'Set a steak about 2.5 cm thick on the raw meat tray. Blot both sides dry with a paper towel. Wash your hands, then salt and pepper both sides.',
      ],
      [
        'Heat the skillet',
        'Heat 1 tbsp sunflower oil in a heavy skillet on high. A dry steak browns well once the oil shimmers. Avoid letting it smoke.',
      ],
      [
        'Sear both sides',
        'Use tongs to lay the steak in the pan away from you. Sear about 1–2 minutes per side, turning for an even brown crust.',
      ],
      [
        'Butter baste',
        'Turn to low. Let the pan cool slightly, then add butter, garlic and rosemary. Spoon foaming butter over pale spots at least three times.',
      ],
      [
        'Check the center',
        'Probe sideways into the thickest part, away from fat and the pan. Cook to at least 63°C / 145°F before removing. Wash the probe between checks.',
      ],
      [
        'Rest on a clean plate',
        'Turn off the burner. Wash the probe and tongs. Lift the steak with the tongs onto a clean plate. Rest at least 3 minutes before cutting.',
      ],
      [
        'Serve the steak',
        'Bring the plate to the counter and ring the bell. Slice across the muscle fibers for a more tender bite.',
      ],
    ],
  },
  {
    id: 'salmon',
    title: 'Lemon Baked Salmon',
    level: 'Intermediate',
    time: '25 min',
    intro: 13,
    skill: 'Roasting & temperature',
    color: '#e68753',
    ingredients: [
      ['asparagus', '5 medium asparagus spears'],
      ['lemon', '1 small lemon'],
      ['salmon', '170 g skin-on salmon fillet'],
      ['oil', '1 tbsp olive oil · 15 ml'],
      ['salt', '1 pinch sea salt'],
      ['pepper', '¼ tsp black pepper'],
    ],
    chapters: [
      [
        'Preheat the oven',
        'Preheat to 200°C / 392°F with the door closed. Use a rimmed baking tray lined with baking paper.',
      ],
      [
        'Trim the asparagus',
        'Rinse and dry the spears. Line up the stalks and trim off the tough, woody ends. Spread them in a single layer on one side of the tray.',
      ],
      [
        'Slice the lemon',
        'Rinse and dry the lemon before cutting through the rind. Slice four thin rounds on the clean board and remove any seeds.',
      ],
      [
        'Prepare the salmon',
        'Lay the boneless fillet skin side down. Blot with a paper towel. Wash your hands. Season fish and spears with oil, salt and pepper. Top fish with lemon.',
      ],
      [
        'Bake on the middle rack',
        'Slide the tray onto the middle rack and close the door. Set a 12-minute timer for fish about 2.5 cm thick. Check thinner pieces early.',
      ],
      [
        'Check for doneness',
        'Use dry mitts to take out the tray. Probe the center of the thickest part. Below 63°C / 145°F, bake longer and recheck with a clean probe.',
      ],
      [
        'Transfer to the plate',
        'Turn off the oven and wash the probe. Look for opaque flakes and crisp-tender spears. Lift everything onto a clean plate with the spatula.',
      ],
      ['Serve the salmon', 'Set the plate on the counter and ring the service bell.'],
    ],
  },
]
export const produce = ['tomato', 'lemon', 'basil', 'rosemary', 'asparagus', 'chives']
export const cutCount = { tomato: 3, mozzarella: 3, onion: 4, garlic: 3, asparagus: 1, lemon: 3, chives: 5 }
export const safeStart =
  'Scrub hands with soap and water for at least 20 seconds before cooking and after handling raw meat, fish or eggs. Never rinse these foods. Rinse produce under running water without soap and dry it.'
export const safeEnd =
  'Keep raw meat, fish and eggs away from ready-to-eat food. Wash tools, boards and counters with hot, soapy water. Refrigerate perishables within 2 hours, or 1 hour above 32°C / 90°F.'
export const safeHeat =
  'Cook whole steaks and fish to at least 63°C / 145°F. Rest steak at least 3 minutes. Scramble eggs until firm with no runny egg. The game uses 71°C / 160°F for the scramble.'
export const safetyPages = [
  ['Before cooking', safeStart],
  ['Keep food separate', safeEnd],
  ['Check with a clean thermometer', safeHeat],
  [
    'Time in the kitchen',
    'Guided pace slows from 12× to 4× for quick actions. Choose a fixed speed in Settings or the timer. Menus pause cooking. In a real kitchen, times are estimates. Check meat and fish with a clean thermometer.',
  ],
]
export const clockText = (seconds) => {
  const n = Math.ceil(Math.max(seconds, 0))
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}
