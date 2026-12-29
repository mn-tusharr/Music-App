const sections = [
  ["What is Half Song?", "A place for lyricists, poets and composers to find each other and finish songs."],
  ["How it works", "Post your words or tune. Send a collaboration request. Once accepted, chat and create."],
  ["Your work", "You own what you post. Before a collaboration opens, both people review and accept recorded terms: equal shares of new work, credit for both, and no publishing, release, licensing, or monetizing without both people’s written agreement. Existing work stays with its creator."],
  ["Community rules", "Post only your own work. Be respectful. No spam or harassment. Report posts or messages from their menus, and mute or block a person from their safety menu."],
  ["Privacy", "We store your email, profile, posts, audio and messages. Profile photos are public to anyone with the link. Signed-in users can play uploaded tunes. Chats are hidden from other users, but the app's administrator can access the database."],
  ["Contact", "Add your contact email here."],
];

export default function About() {
  return (
    <main className="studio-page about-page">
      <header className="page-heading"><p className="eyebrow">A little about the room</p><h1>About Half Song</h1><p>A place for unfinished ideas to find their people.</p></header>
      <div className="about-sections">
        {sections.map(([title, text], index) => <article key={title} className="about-card"><span className="about-number">{String(index + 1).padStart(2, "0")}</span><div><h2>{title}</h2><p>{text}</p></div></article>)}
      </div>
    </main>
  );
}
