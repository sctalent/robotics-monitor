// The robotics subnets this monitor follows. The page and the server both read this list,
// so adding a subnet means adding an entry here and an adapter in src/subnets/.
export const SUBNETS = [
  {
    netuid: 49, slug: 'nepher', name: 'Nepher Robotics', short: 'Nepher',
    focus: 'Robot control-policy tournaments in NVIDIA Isaac Sim and Isaac Lab.',
    site: 'https://www.nepher.ai/', competitionsUrl: 'https://www.nepher.ai/tournament', github: 'nepher-ai',
  },
  {
    netuid: 80, slug: 'openroboto', name: 'OpenRoboto', short: 'OpenRoboto',
    focus: 'π0.5 VLA fine-tuning, simulation and xArm trials, task authoring and egocentric data.',
    site: 'https://openroboto.ai/', competitionsUrl: 'https://openroboto.ai/', github: 'openroboto-ai',
    // Pages that only OpenRoboto's public API supports.
    extras: [['seasons', 'All seasons'], ['submissions', 'Submissions'], ['payouts', 'Payouts']],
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
