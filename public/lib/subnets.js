// The robotics subnets this monitor follows. The page and the server both read this list,
// so adding a subnet means adding an entry here and an adapter in src/subnets/.
export const SUBNETS = [
  {
    netuid: 42, slug: 'cadmind', name: 'CADmind', short: 'CADmind',
    focus: 'Functional CAD designs from natural-language prompts, from parts and enclosures to drones and robots.',
    site: 'https://cadmind.ai/', competitionsUrl: 'https://cadmind.ai/', github: 'cadmindai',
  },
  {
    netuid: 49, slug: 'nepher', name: 'Nepher Robotics', short: 'Nepher',
    focus: 'Robot control-policy tournaments in NVIDIA Isaac Sim and Isaac Lab.',
    site: 'https://www.nepher.ai/', competitionsUrl: 'https://www.nepher.ai/tournament', github: 'nepher-ai',
  },
  {
    netuid: 58, slug: 'attune', name: 'Attune', short: 'Attune',
    focus: 'Robot foundation models: Vector skill competitions (King of the Hill on policies) and human contribution rounds.',
    site: 'https://attune.robotensor.ai/', competitionsUrl: 'https://vector.robotensor.ai/', github: 'robotensor',
  },
  {
    netuid: 80, slug: 'openroboto', name: 'OpenRoboto', short: 'OpenRoboto',
    focus: 'π0.5 VLA fine-tuning, simulation and xArm trials, task authoring and egocentric data.',
    site: 'https://openroboto.ai/', competitionsUrl: 'https://openroboto.ai/', github: 'openroboto-ai',
    // Pages that only OpenRoboto's public API supports.
    extras: [['seasons', 'All seasons'], ['submissions', 'Submissions'], ['payouts', 'Payouts']],
  },
  {
    netuid: 112, slug: 'thor', name: 'THOR', short: 'THOR',
    focus: 'Open-source robotics lab and marketplace for robotics training data: egocentric and teleoperation labelling orders.',
    site: 'https://thormachines.ai/', competitionsUrl: 'https://thormachines.ai/dashboard', github: 'thorrobotics',
  },
  {
    netuid: 124, slug: 'swarm', name: 'Swarm', short: 'Swarm',
    focus: 'Drone autopilot policies: patrol, search and rescue, King of the Hill per family.',
    site: 'https://swarm124.com/', competitionsUrl: 'https://swarm124.com/', github: 'swarm-subnet',
  },
  {
    netuid: 131, slug: 'unidroid', name: 'Unidroid', short: 'Unidroid',
    focus: 'World models and VLAs for custom robots, datasets and rewarded challenges.',
    site: 'https://unidroid.ai/', competitionsUrl: 'https://unidroid.ai/challenges', github: 'Unidroid-AI',
  },
];

export const SECTIONS = [['competitions', 'Competitions'], ['miners', 'Miners & emissions'], ['github', 'GitHub'], ['discord', 'Announcements']];

export function subnetByNetuid(netuid) {
  return SUBNETS.find(subnet => subnet.netuid === Number(netuid)) || null;
}

export function githubSnapshotName(org) {
  return 'github-' + org.toLowerCase();
}
