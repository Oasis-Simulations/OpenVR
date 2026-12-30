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
      ['basil', '6 basil leaves'],
      ['oil', '1 tbsp extra virgin olive oil'],
      ['salt', '1 pinch sea salt'],
    ],
    chapters: [
      [
        'Prepare the tomato',
        'Take a ripe tomato from the prep rail. Rinse it under running water, pat dry and remove the stem. Slice it into even rounds about 6 mm thick.',
      ],
      [
        'Slice the mozzarella',
        'Drain the cheese and blot it dry. Match your slices to the tomato. Use a sharp knife and gentle strokes.',
      ],
      [
        'Arrange the slices',
        'Overlap the red and white rounds on a clean plate. Alternate them so every bite has both tomato and cheese.',
      ],
      [
        'Add fresh basil',
        'Rinse the basil, pat dry and scatter the leaves over the slices just before serving.',
      ],
      [
        'Dress the salad',
        'Drizzle with 15 ml of extra virgin olive oil. Finish with a pinch of flaky salt. Salt draws out the tomato juice, so serve promptly.',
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
      ['chives', '1 tbsp fresh chives'],
      ['eggs', '3 large eggs'],
      ['salt', '1 pinch salt'],
      ['butter', '1 tbsp unsalted butter · 14 g'],
    ],
    chapters: [
      [
        'Chop the chives',
        'Rinse and dry the chives. Gather the stems in a tight bundle and slice crosswise into thin rings. Keep them away from raw eggs.',
      ],
      [
        'Crack three eggs',
        'Tap each egg on the top rim of the mixing bowl. The shell opens over the bowl. Lift for the next egg, then wash your hands with soap and water.',
      ],
      [
        'Beat with salt',
        'Add a pinch of salt. Whisk briskly until the yolks and whites blend into a uniform yellow with no white streaks.',
      ],
      [
        'Melt the butter',
        'Turn the skillet burner to low. Add butter and let it foam gently without browning.',
      ],
      [
        'Fold over low heat',
        'Pour the eggs into the skillet. Sweep the spatula across the bottom, folding the curds for about 2–4 minutes until set with no runny egg.',
      ],
      [
        'Plate and garnish',
        'Switch off the burner. Lift the curds out with the spatula and sprinkle the chopped chives on top.',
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
      ['onion', '½ peeled red onion · 60 g'],
      ['garlic', '1 peeled garlic clove'],
      ['tomato', '2 ripe tomatoes · 320 g'],
      ['stoveOil', '1 tbsp olive oil'],
      ['stoveSalt', '1 pinch salt'],
      ['stock', '250 ml vegetable stock'],
      ['basil', '6 basil leaves'],
    ],
    chapters: [
      [
        'Prepare the vegetables',
        'Dice the onion on its flat side. Mince the garlic. Wash and chop the tomatoes into rough chunks, keeping the juices. Keep the three piles separate.',
      ],
      [
        'Soften the onion',
        'Heat olive oil in the pot over medium heat. Add onion and a pinch of salt. Stir for 4–5 minutes until translucent. Avoid brown edges.',
      ],
      [
        'Cook the garlic',
        'Stir the minced garlic through the onion for about 30 seconds. As soon as it smells fragrant, add the juicy tomatoes.',
      ],
      [
        'Add the tomatoes',
        'Add both tomatoes and stir, pressing a few pieces with the spoon. Cook until their juices pool, about 3 minutes.',
      ],
      [
        'Bring to a boil',
        'Pour in 250 ml of vegetable stock. Raise the heat until large bubbles break across the surface.',
      ],
      [
        'Simmer gently',
        'Turn down to low and simmer uncovered for about 12 minutes, stirring occasionally. The broth should thicken, with chunks still visible.',
      ],
      [
        'Finish off heat',
        'Switch off the burner. Use dry mitts to move the pot to a cool burner. Rinse and tear in the basil. Stir once more to release its aroma.',
      ],
      [
        'Ladle into a bowl',
        'Dip the ladle into the soup. Hold it level as you move to the bowl and pour into the center. Serve two ladles.',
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
      ['stoveSalt', '½ tsp kosher salt'],
      ['pepper', '¼ tsp black pepper'],
      ['searOil', '1 tbsp sunflower oil'],
      ['butter', '2 tbsp butter · 28 g'],
      ['garlic', '2 peeled garlic cloves'],
      ['rosemary', '1 sprig rosemary'],
    ],
    chapters: [
      [
        'Prepare the aromatics',
        'Crush the peeled garlic with the flat of the knife. Rinse and thoroughly dry the rosemary so it won’t spatter. Set them aside.',
      ],
      [
        'Dry and season',
        'Place the steak on its own raw meat tray. Pat both sides dry with a disposable towel. Wash your hands, then season both sides with salt and pepper.',
      ],
      [
        'Heat the skillet',
        'Set the skillet to high. Add sunflower oil and wait until it shimmers. A hot pan and a dry surface help form a crust.',
      ],
      [
        'Sear both sides',
        'Lower the steak away from you with tongs. Sear each face for about 1–2 minutes. Turn with tongs to build an even brown crust.',
      ],
      [
        'Butter baste',
        'Lower the heat. Add the butter, crushed garlic and rosemary. Spoon the foaming butter over the steak, especially the thicker areas.',
      ],
      [
        'Check the center',
        'Probe the thickest part from the side, clear of the skillet. Verify at least 63°C / 145°F before removing the steak. Clean the probe after each use.',
      ],
      [
        'Rest on a clean plate',
        'Turn off the burner. Clean the tongs before lifting the steak to a clean plate. Rest at least 3 minutes before cutting or serving.',
      ],
      [
        'Serve the steak',
        'Present the rested steak at the counter and ring the bell. Slice across the grain when eating.',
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
      ['lemon', '1 lemon'],
      ['salmon', '1 pin-boned salmon fillet · 170 g'],
      ['oil', '1 tbsp olive oil'],
      ['salt', '1 pinch sea salt'],
      ['pepper', '¼ tsp pepper'],
    ],
    chapters: [
      [
        'Preheat the oven',
        'Set the oven to 200°C / 392°F. Let it preheat with the door closed while you prepare the asparagus and lemon.',
      ],
      [
        'Trim the asparagus',
        'Wash and dry the spears. Line them up on the board and cut off the pale, woody ends. Spread the spears on one side of the baking tray.',
      ],
      [
        'Slice the lemon',
        'Rinse the lemon before you slice through the rind. Cut thin rounds on the clean produce board.',
      ],
      [
        'Prepare the salmon',
        'Use a boneless fillet. Pat it dry on the lined tray with a disposable towel, skin side down. Wash your hands, season the fish and vegetables, then add the lemon.',
      ],
      [
        'Bake on the middle rack',
        'Slide the tray onto the middle rack, close the door and set a 12 minute timer. A thicker fillet can take longer. Check early.',
      ],
      [
        'Check for doneness',
        'Open the oven and use a dry mitt to pull out the tray. Probe the thickest part. Return to the oven if below 63°C / 145°F. Clean the probe after use.',
      ],
      [
        'Transfer to the plate',
        'Turn off the oven. Use the spatula to move the fish, lemon and asparagus to a clean plate.',
      ],
      ['Serve the salmon', 'Set the plate on the counter and ring the service bell.'],
    ],
  },
]
export const produce = ['tomato', 'lemon', 'basil', 'rosemary', 'asparagus', 'chives']
export const cutCount = { tomato: 3, mozzarella: 3, onion: 4, garlic: 3, asparagus: 1, lemon: 3, chives: 5 }
export const safeStart =
  'Start with clean tools and hands. Wash hands with soap and water for 20 seconds. Rinse produce under running water without soap and dry it. Never rinse raw eggs, meat or fish.'
export const safeEnd =
  'Keep raw meat, fish and eggs separate from ready-to-eat food. Wash tools, boards and counters with hot soapy water after raw contact. Refrigerate perishables within 2 hours, or 1 hour above 32°C / 90°F.'
export const safeHeat =
  'Cook whole steaks to at least 63°C / 145°F before resting for at least 3 minutes. Cook fish to 63°C / 145°F. Scrambled eggs should be firm, with no runny egg. For egg dishes aim for 71°C / 160°F.'
export const safetyPages = [
  ['Before cooking', safeStart],
  ['Keep food separate', safeEnd],
  ['Check with a clean thermometer', safeHeat],
  [
    'Time in the kitchen',
    'The durations here describe real cooking. The game starts at 12× speed. Change the pace in Settings or the timer. Menus pause cooking. Always check your food in a real kitchen.',
  ],
]
export const clockText = (seconds) => {
  const n = Math.ceil(Math.max(seconds, 0))
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}
