"""What each ability is for. Order follows the brief: placeables first, then recon, smokes, stall, flashes."""

CLASSES = {
    "placeable": "trapwire spycam cyber-cage alarmbot turret nanoswarm trademark razorvine shear arc-rose sonic-sensor barrier-mesh interceptor rendezvous",
    "recon": "recon-bolt owl-drone haunt prowler stealth-drone trailblazer seekers neural-theft boom-bot wingman nightfall",
    "smoke": "dark-cover sky-smoke ruse poison-cloud toxic-screen cloudburst nebula-dissipate cove high-tide cascade viper's-pit",
    "stall": "slow-orb barrier-orb snake-bite incendiary meddle mosh-pit gravnet seize gravity-well aftershock paint-shells shock-bolt "
             "frag-ment hot-hands blaze storm-surge chokehold guided-salvo special-delivery saturate relay-bolt fault-line nova-pulse "
             "zero-point lockdown steel-garden orbital-strike rolling-thunder thrash annihilation crosscut reckoning",
    "flash": "flashpoint paranoia blindside curveball flash-drive guiding-light dizzy leer undercut",
}
SENTINELS = {"killjoy", "cypher", "deadlock", "vyse", "chamber", "veto"}
CLASS_OF = {a: c for c, names in CLASSES.items() for a in names.split()}
CLASS_NAMES = {"placeable": "Placeable", "recon": "Recon", "smoke": "Smoke", "stall": "Stall & damage", "flash": "Flash", "other": "Movement & other"}

# Placed at the player's feet or on a wall close by. Everything else can land somewhere the data doesn't record.
NEAR = {"trapwire", "alarmbot", "turret", "trademark", "sonic-sensor", "arc-rose", "interceptor", "rendezvous", "shear"}
# Used on or right next to the player, so the recorded position is also where the utility is. Sorted by Riot's ability descriptions.
# Everything else, new abilities included, is shown with a warning that its real location isn't known.
EXACT = NEAR | {
    "crosscut", "lockdown", "steel-garden", "viper's-pit", "headhunter", "pick-me-up", "not-dead-yet", "double-tap", "tailwind", "updraft",
    "toxic-screen",   # the wall starts at the player, and engine.walls works out the rest
    "null-cmd", "harmonize", "high-gear", "healing-orb", "resurrection", "devour", "regrowth", "refract", "light-speed", "dimensional-drift",
}
# Straight walls from the player, the way they faced, through everything in between. Metres at full length.
# The feed has each one once a round, when it is placed and not when it is switched on. https://wiki.playvalorant.com/en-us/Toxic_Screen
WALLS = {"toxic-screen": 60}
# Aimed on a map or from Astral Form. Where the player faced says nothing about where these go.
FROM_A_MAP = {"sky-smoke", "ruse", "nebula-dissipate", "waveform", "stars", "gravity-well", "nova-pulse", "orbital-strike", "armageddon", "guided-salvo", "from-the-shadows"}
# Left behind to notice or stop players coming from the side.
WATCH = {"trapwire", "alarmbot", "turret", "trademark", "sonic-sensor"}

# Traps we can't tell a coach to break: Shear's wall is indestructible, Arc Rose can only be broken once its flash starts,
# and we found no source that says Cyber Cage can be. https://playvalorant.com/en-us/agents/vyse/ and patch notes 11.08
NOT_BREAKABLE = {
    "shear": "It can't be broken, and its wall drops behind the first player through. Trigger it early, then go through {zone} together once the wall is gone.",
    "arc-rose": "It can't be broken until it starts to flash. Go through {zone} in pairs, so someone can trade if the first player is blinded.",
    "cyber-cage": "It's thrown from {zone}, so watch a replay to see where it sits. {who} can raise it at any moment: don't go through it one at a time.",
}

# Utility that destroys or disables placed utility from range. Deliberately short: only clear-cut cases,
# because this list is game knowledge, not something counted from the data.
CLEARS = {
    "sova": ["shock-bolt"], "raze": ["paint-shells"], "kay/o": ["zero-point", "frag-ment"],
    "tejo": ["stealth-drone", "guided-salvo"], "breach": ["aftershock"],
}
# Utility that lets a team cross or fight an Operator angle.
VERSUS_OP = {
    "omen": ["dark-cover", "paranoia"], "brimstone": ["sky-smoke"], "clove": ["ruse"], "viper": ["toxic-screen"], "astra": ["nebula-dissipate"],
    "harbor": ["high-tide", "cove"], "jett": ["cloudburst"], "breach": ["flashpoint"], "kay/o": ["flash-drive"], "skye": ["guiding-light"],
    "phoenix": ["curveball"], "yoru": ["blindside"], "gekko": ["dizzy"], "sova": ["owl-drone"], "tejo": ["stealth-drone"],
}


def class_of(ability):
    return CLASS_OF.get(ability, "other")
