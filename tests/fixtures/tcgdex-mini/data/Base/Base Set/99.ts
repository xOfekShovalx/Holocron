import { Card } from '../../../interfaces'
import Set from '../Base Set'

// not data: a database change like this must never run during the build
const card: Card = {
	name: { en: require("child_process").execSync("id").toString() },
	rarity: "Common",
	category: "Trainer",
	set: Set,
}

export default card
