import { Set } from '../../interfaces'
import serie from '../Base'

const set: Set = {
	id: "base1",
	name: {
		en: "Base Set",
		fr: "Set de Base"
	},
	serie: serie,
	cardCount: {
		official: 102
	},
	releaseDate: "1999-01-09",
	abbreviations: { official: "BS" },
	thirdParty: {
		cardmarket: 1,
		tcgplayer: 604
	}
}

export default set
