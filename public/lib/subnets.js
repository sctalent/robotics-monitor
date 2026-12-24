// The subnets this monitor follows: the robotics subnets, then a few watched alongside them that are not robotics
// (robotics: false). The page and the server both read this list, so adding a subnet means adding an entry here
// and an adapter in src/subnets/.
export const SUBNETS = [
  {
    netuid: 1, slug: 'apex', name: 'Apex', short: 'Apex',
    focus: 'Robot assembly and humanoid control in simulation, alongside software and model optimization competitions.',
    site: 'https://apex.macrocosmos.ai/', competitionsUrl: 'https://apex.macrocosmos.ai/', github: 'macrocosm-os', githubPrefix: 'apex',
    details: [['submissions', 'Submissions'], ['leaders', 'Leader history'], ['archive', 'Completed competitions']],
  },
  {
    netuid: 42, slug: 'cadmind', name: 'CADmind', short: 'CADmind',
    focus: 'Functional CAD designs from natural-language prompts, from parts and enclosures to drones and robots.',
    site: 'https://cadmind.ai/', competitionsUrl: 'https://cadmind.ai/', github: 'cadmindai',
    details: [['gallery', 'Design gallery']],
  },
  {
    netuid: 49, slug: 'nepher', name: 'Nepher Robotics', short: 'Nepher',
    focus: 'Robot control-policy tournaments in NVIDIA Isaac Sim and Isaac Lab.',
    site: 'https://www.nepher.ai/', competitionsUrl: 'https://www.nepher.ai/tournament', github: 'nepher-ai',
    details: [['tournaments', 'Tournaments'], ['winners', 'Winners'], ['highlights', 'Highlights']],
  },
  {
    netuid: 58, slug: 'attune', name: 'Attune', short: 'Attune',
    focus: 'Robot foundation models: Vector skill competitions (King of the Hill on policies) and human contribution rounds.',
    site: 'https://attune.robotensor.ai/', competitionsUrl: 'https://vector.robotensor.ai/', github: 'robotensor',
    details: [['submissions', 'Submissions'], ['rounds', 'Rounds'], ['weights', 'Weights']],
  },
  {
    netuid: 80, slug: 'openroboto', name: 'OpenRoboto', short: 'OpenRoboto',
    focus: 'π0.5 VLA fine-tuning, simulation and xArm trials, task authoring and egocentric data.',
    site: 'https://openroboto.ai/', competitionsUrl: 'https://openroboto.ai/', github: 'openroboto-ai',
    // OpenRoboto's detail tabs are built in the page (views/extras.js) because its API allows browsers.
    extras: [['seasons', 'All seasons'], ['submissions', 'Submissions'], ['payouts', 'Payouts']],
  },
  {
    netuid: 112, slug: 'thor', name: 'THOR', short: 'THOR',
    focus: 'Open-source robotics lab and marketplace for robotics training data: egocentric and teleoperation labelling orders.',
    site: 'https://thormachines.ai/', competitionsUrl: 'https://thormachines.ai/revenue', github: 'thorrobotics',
    details: [['revenue', 'Revenue']],
  },
  {
    netuid: 124, slug: 'swarm', name: 'Swarm', short: 'Swarm',
    focus: 'Drone autopilot policies: patrol, search and rescue, King of the Hill per family.',
    site: 'https://swarm124.com/', competitionsUrl: 'https://swarm124.com/', github: 'swarm-subnet',
    details: [['submissions', 'Submissions'], ['kings', 'Kings'], ['families', 'Families']],
  },
  {
    netuid: 131, slug: 'unidroid', name: 'Unidroid', short: 'Unidroid',
    focus: 'World models and VLAs for custom robots, datasets and rewarded challenges.',
    site: 'https://unidroid.ai/', competitionsUrl: 'https://unidroid.ai/challenges', github: 'Unidroid-AI',
    details: [['submissions', 'Submissions'], ['validators', 'Validators'], ['resources', 'Brains & datasets']],
  },
  // Watched alongside, not robotics. Some were once listed as robotics; their slots have changed purpose or owner.
  {
    netuid: 44, slug: 'autonomy', name: 'Autonomy', short: 'Autonomy', robotics: false,
    focus: 'Testing AI agents and machines in simulated copies of the real world. Formerly Score, computer vision on cameras.',
    site: 'https://www.wearescore.com/', competitionsUrl: 'https://www.wearescore.com/', github: 'score-technologies',
  },
  {
    netuid: 72, slug: 'coldev', name: 'coldev', short: 'coldev', robotics: false,
    focus: 'Collaborative software development. The slot was StreetVision (street imagery for autonomous driving).',
    site: 'https://www.natix.network/', competitionsUrl: 'https://www.natix.network/', github: 'natixnetwork',
  },
  {
    netuid: 78, slug: 'sentinel', name: 'Sentinel', short: 'Sentinel', robotics: false,
    focus: 'Confidential MCP servers for AI agents in Intel TDX enclaves. The slot was Loosh AI, then Vocence and UMI.',
    site: 'https://www.vocence.ai/', competitionsUrl: 'https://www.vocence.ai/', github: 'vocence-78',
  },
  {
    netuid: 116, slug: 'carbon', name: 'Carbon', short: 'Carbon', robotics: false,
    focus: 'Fast ML stand-ins for engineering physics simulations: King of the Hill per challenge board.',
    site: 'https://carbonphysics.ai/', competitionsUrl: 'https://dashboard.carbonphysics.ai/', github: 'carbonphysicsai',
    details: [['boards', 'Board tables']],
  },
];

export function isRobotics(subnet) {
  return subnet?.robotics !== false;
}

// Recorded events keep the name a subnet had at the time; the page shows the current one.
export function subnetName(event) {
  return subnetByNetuid(event.netuid)?.name || event.subnet;
}

export const SECTIONS = [['competitions', 'Competitions'], ['emissions', 'Emissions'], ['miners', 'Miners'], ['github', 'GitHub'], ['discord', 'Announcements']];

export function subnetByNetuid(netuid) {
  return SUBNETS.find(subnet => subnet.netuid === Number(netuid)) || null;
}

// Every tab of a subnet page, in order: the common sections, then the subnet's own.
export function tabsOf(subnet) {
  return [...SECTIONS, ...(subnet.extras || []), ...(subnet.details || [])];
}

export function githubSnapshotName(org) {
  return 'github-' + org.toLowerCase();
}
