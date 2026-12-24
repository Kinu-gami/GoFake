import { Page } from './Page.jsx';

export default function Privacy() {
  return (
    <Page title="Privacy policy" updated="19 December 2026">
      <p>GoFake is built to know as little about the real you as possible. This page says exactly what that means, and where it stops.</p>
      <h2>What we never ask for</h2>
      <p>Your real name, email or phone number.</p>
      <h2>What we store</h2>
      <ul>
        <li><strong>Your fake:</strong> its name, description, location and face or photo, when you made it, and roughly when it was last here. Everyone can see these, except the last one: it decides who comes first under People, and only our administrators see it.</li>
        <li><strong>Who you follow and who you blocked.</strong> Everyone can see who you follow. Only you can see who you blocked.</li>
        <li><strong>Your messages and comments</strong>, with any GIF or photo. They are public and linked to your fake. If you post without a fake, we store no link between the message and your browser.</li>
        <li><strong>Your guesses and votes</strong>, so that each counts once. Nobody can see who guessed or voted what: only the totals are shown. Votes are deleted after 30 days.</li>
        <li><strong>A place in line</strong> for a surprise chat, for up to a day, and <strong>invite links</strong> you make, for 7 days. We keep only a scrambled copy of each link.</li>
        <li><strong>What's new for you</strong>, such as who followed you, kept for up to 60 days.</li>
        <li><strong>Your chats.</strong> Only you and the other person can open them. Once a chat is accepted, each of you can tell whether the other has read a message, but not when. Chats are stored on our server and are not end-to-end encrypted. Our moderators see part of one only if one of you reports the other and chooses to include the last 20 messages.</li>
        <li><strong>Scrambled versions of your password and secret code.</strong> We can check them, but we can't read them or send them to you.</li>
        <li><strong>Photos</strong> are redrawn before we store them, which removes the hidden details phones add, such as where and when one was taken. What can be seen in the picture stays, so check it for faces, names and places. A profile photo is optional, is cut to a small square, and is deleted when you change or remove it. The camera is only on while you take a photo, and nothing is sent until you publish.</li>
        <li><strong>How many people visit, and what sent them.</strong> Your browser remembers the day it was last counted, and tells us once a day, with the name of the site or app that linked here (such as google.com or Instagram), which we tell from the link, or from the name an app adds to its browser. We keep only totals for each day: no address, no identifier, no page.</li>
        <li><strong>Results of our checks</strong>, such as "possible spam", kept for up to 180 days.</li>
      </ul>
      <h2>Cookies</h2>
      <ul>
        <li>One keeps you signed in to your fake, for up to a year.</li>
        <li>One lets a browser react and report once per message, for up to 30 days. Our database holds only scrambled versions of both.</li>
      </ul>
      <h2>Your IP address</h2>
      <p>Your device sends it with every request, as on any website. We turn it into a scrambled code to limit how often one address can post, sign in or make fakes. That code changes daily, expires within a day, and is never stored with your fake or messages. We never show it to anyone.</p>
      <h2>Who else is involved</h2>
      <ul>
        <li><strong>Hosting and database companies</strong> run our servers. They may keep their own technical logs, including IP addresses, for a limited time.</li>
        <li><strong>An automated moderation service</strong> receives the words and photos of profiles, messages and comments, with any GIF, so it can check them. For a comment, it also gets the message you're answering. It isn't told who sent it. It never receives private chats: simple rules on our own server check those.</li>
        <li><strong>GIPHY</strong> supplies GIFs. Your search goes through our server, but the images load from GIPHY directly, so GIPHY can see your IP address.</li>
        <li><strong>Cloudflare Turnstile</strong> may check that you're human, only if you post or make fakes many times in a row.</li>
        <li><strong>Advertisers.</strong> Ad images load from the advertiser's or Google's servers, which can then see your IP address. Google may also set cookies. We ask for non-personalised ads only, and we never pass on what you write or read.</li>
      </ul>
      <h2>How fake is fake?</h2>
      <p>Other people can't see who you are. But no website can promise total anonymity. The companies above may hold technical logs, the law can require information to be handed over, and what you write can give you away.</p>
      <h2>How long we keep things</h2>
      <ul>
        <li>Your fake, messages and chats stay until you delete them or we remove them.</li>
        <li>You can edit or delete what you posted as your fake. We don't keep the old words, and an edited message says so. Deleting a message deletes its comments too.</li>
        <li>Deleting your fake, under "Change my fake", deletes its profile and photo, follows, guesses, votes, chats, messages and comments. Photos in your messages, and other people's comments on your messages, follow within hours.</li>
        <li>Deleting a chat removes it for you. It's deleted from our server once both of you have done so.</li>
        <li>Rejected and removed messages are deleted after 30 days. If one was refused because of contact details, those are removed straight away.</li>
        <li>Reports we've dealt with, including any chat messages in them, are deleted after 180 days.</li>
      </ul>
      <h2>Messages without a fake</h2>
      <p>Because nothing ties them to you, we can't confirm that one is yours. If a message shows your personal information, report it with the flag and choose "Shares personal information".</p>
    </Page>
  );
}
