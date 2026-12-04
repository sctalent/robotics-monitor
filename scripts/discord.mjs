// Reads team announcements for each robotics subnet from the read-only Discord archive (MongoDB).
// A post counts as a team post when its author has the Owner or Subnet role and is not a bot.
// Only those posts are published, as short excerpts with a link to Discord.
import { MongoClient } from 'mongodb';

const GUILD = '799672011265015819';
const WINDOW_DAYS = 30;
const KEEP_POSTS = 40;
const EXCERPT = 700;
// Roles are stored as a JSON string ('["Owner","Subnet"]'); the pattern also matches a plain array element.
const TEAM_ROLES = /(^|")(Owner|Subnet)("|$)/;
// Words that usually mark a post miners need to act on. Two different hits in a top-level post make it important.
const KEYWORDS = /\b(tracks?|phase|kick\w*off|announc\w*|releas\w*|launch\w*|deadline|season|rotation|epoch|scor(?:e|es|ing)|rules?|version|v\d+(?:\.\d+)+|breaking|halt\w*|pause\w*|resum\w*|reset|payouts?|rewards?|burn\w*|regist\w*|validators?|bug|fix(?:ed|es)?|deploy\w*|migrat\w*|maintenance|downtime|upgrad\w*|competition|challenge|tournament|leaderboard|benchmark)\b/gi;

// A post announcing that something opens: "Season 2 is live", "new track", "challenge opens Monday", "submissions are open".
const OPENING = /\b(new|next|upcoming)\s+(season|track|challenge|competition|tournament|family|task|phase|round|skill)s?\b|\b(season|track|challenge|competition|tournament|family|phase|round|skill|submissions?)\b[^.!?\n]{0,40}\b(is|are|now|will be|goes|go)?\s*(open(s|ed|ing)?|live|launch(es|ed|ing)?|start(s|ed|ing)?)\b/i;

function classify(content, topLevel) {
  const hits = [...new Set((content.match(KEYWORDS) || []).map(word => word.toLowerCase()))];
  const opening = OPENING.test(content);
  if (opening) hits.unshift('opening');
  return { keywords: [...new Set(hits)].slice(0, 6), important: topLevel && ((content.length >= 120 && hits.length >= 2) || (opening && content.length >= 30)) };
}

async function latestDatabase(client, requested) {
  if (requested) return requested;
  // The archive is split by year (discord-2026, …); use the newest one.
  const { databases } = await client.db('admin').admin().listDatabases({ nameOnly: true }).catch(() => ({ databases: [] }));
  const names = databases.map(item => item.name).filter(name => /^discord-\d{4}$/.test(name)).sort();
  return names.at(-1) || 'discord-2026';
}

export async function readDiscord({ uri, database, subnets }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000, readPreference: 'secondaryPreferred', appName: 'robotics-monitor' });
  await client.connect();
  try {
    const name = await latestDatabase(client, database);
    const db = client.db(name);
    const since = new Date(Date.now() - WINDOW_DAYS * 86400_000).toISOString();
    const day = new Date(Date.now() - 86400_000).toISOString();
    const data = {};
    for (const subnet of subnets) {
      const channel = await db.collection('channels').findOne(
        { netuid: subnet.netuid, channel_type: 'SUBNET', deleted_at: null }, { sort: { visible: -1, capture_started_at: -1 } });
      if (!channel) { data[subnet.netuid] = { channel: null, posts: [], stats: null }; continue; }
      const threads = await db.collection('channels').find({ parent_channel_id: channel._id }, { projection: { discord_channel_id: 1, name: 1, discord_name: 1 } }).toArray();
      const places = new Map([[channel._id, { thread: null, discordId: channel.discord_channel_id }],
        ...threads.map(thread => [thread._id, { thread: thread.discord_name || thread.name || 'Thread', discordId: thread.discord_channel_id }])]);
      const ids = [...places.keys()];
      const authors = await db.collection('chat_messages').distinct('discord_user_id', { channel_id: { $in: ids }, message_time: { $gte: since } });
      const team = await db.collection('discord_users').find(
        { _id: { $in: authors }, is_bot: { $ne: true }, discord_roles: TEAM_ROLES },
        { projection: { display_name: 1, username: 1, discord_role: 1 } }).toArray();
      const people = new Map(team.map(user => [user._id, user]));
      const posts = await db.collection('chat_messages').find(
        { channel_id: { $in: ids }, discord_user_id: { $in: [...people.keys()] }, message_time: { $gte: since }, content: { $nin: [null, ''] } },
        { sort: { message_time: -1 }, limit: KEEP_POSTS, projection: { channel_id: 1, discord_user_id: 1, content: 1, message_time: 1, parent_message_id: 1, discord_message_id: 1 } }).toArray();
      const [messages24h, last] = await Promise.all([
        db.collection('chat_messages').countDocuments({ channel_id: { $in: ids }, message_time: { $gte: day } }),
        db.collection('chat_messages').findOne({ channel_id: { $in: ids } }, { sort: { message_time: -1 }, projection: { message_time: 1 } }),
      ]);
      data[subnet.netuid] = {
        channel: { name: channel.discord_name || channel.name, url: 'https://discord.com/channels/' + GUILD + '/' + channel.discord_channel_id },
        posts: posts.map(post => {
          const place = places.get(post.channel_id);
          const author = people.get(post.discord_user_id);
          const content = String(post.content);
          const topLevel = !place.thread && !post.parent_message_id;
          return {
            id: String(post._id), at: new Date(post.message_time).toISOString(),
            author: author?.display_name || author?.username || 'Team member', role: author?.discord_role || null,
            thread: place.thread, reply: Boolean(post.parent_message_id),
            text: content.length > EXCERPT ? content.slice(0, EXCERPT).trimEnd() + '…' : content,
            url: place.discordId && post.discord_message_id ? 'https://discord.com/channels/' + GUILD + '/' + place.discordId + '/' + post.discord_message_id : null,
            ...classify(content, topLevel),
          };
        }),
        stats: { messages24h, lastMessageAt: last ? new Date(last.message_time).toISOString() : null, teamMembers: people.size, windowDays: WINDOW_DAYS },
      };
    }
    return { data, database: name };
  } finally {
    await client.close();
  }
}
