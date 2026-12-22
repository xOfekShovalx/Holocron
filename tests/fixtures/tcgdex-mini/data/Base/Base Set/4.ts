import { Card } from '../../../interfaces'
import Set from '../Base Set'

// a comment, a joined string, an escaped quote and a trailing comma, as the real files have them
const card: Card = {
	name: {
		en: "Charizard",
		fr: "Dracaufeu"
	},
	illustrator: "Mitsuhiro Arita",
	rarity: "Rare",
	category: "Pokemon",
	set: Set,
	dexId: [6],
	hp: 120,
	types: ["Fire"],
	evolveFrom: { en: "Charmeleon" },
	stage: "Stage2",
	abilities: [{
		type: "Pokemon Power",
		name: { en: "Energy Burn" },
		effect: { en: "As often as you like during your turn, you may turn all Energy attached to Charizard into Fire Energy " +
			"for the rest of the turn. This power can't be used if Charizard is Asleep, Confused, or Paralyzed." }
	}],
	attacks: [{
		cost: ["Fire", "Fire", "Fire", "Fire"],
		name: { en: 'Fire Spin' },
		effect: { en: 'Discard 2 Energy cards attached to Charizard in order to use this attack. It\'s hot.' },
		damage: 100,
	}],
	weaknesses: [{ type: "Water", value: "×2" }],
	resistances: [{ type: "Fighting", value: "-30" }],
	retreat: 3,
	variants: [
		{ type: "holo", subtype: "unlimited", thirdParty: { cardmarket: 273696, tcgplayer: 42346 } },
		{ type: "holo", subtype: "shadowless", stamp: ["1st-edition"], thirdParty: { tcgplayer: 106996, cardmarket: 660227 } },
	],
}

export default card
