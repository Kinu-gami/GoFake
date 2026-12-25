import { Link } from 'react-router';
import { Page } from './Page.jsx';

export default function About() {
  return (
    <Page title="About GoFake">
      <p>Every other app asks who you really are. GoFake asks who you'd like to be for the next ten minutes.</p>
      <h2>Everyone is pretending</h2>
      <p>Make up a person: a silly name, a drawn face (or a photo of your potato), a made-up location and a story. Nobody is being fooled, because everybody here knows that everybody is fake. That's the fun of it.</p>
      <h2>What you can do</h2>
      <p>Post to the feed, comment, react, follow other fakes, and chat with them one to one. The first message to someone is a request: they decide whether to talk to you. Or press Surprise me, and meet a random fake who also wants to talk. If nobody is free, you wait in line and meet the next one. You can also send a friend a link, and fake-chat with them. You can change your name and face whenever you like.</p>
      <p>There's a silly question to answer every day, and Two truths and a lie: you write three claims, and everyone else guesses which one you made up. Once a week, the fake with the most votes wins the crown.</p>
      <h2>No email, no phone number</h2>
      <p>A name and a password bring you back on any device. You also get a secret code, for the day you forget the password. Keep it somewhere: without an email, we can't send you a new one.</p>
      <h2>Pretend, but don't hurt</h2>
      <p>Don't pretend to be a real person, and don't use a fake to trick someone out of money, photos or private details. The <Link to="/guidelines">rules</Link> are short. GoFake is for people who are 18 or older.</p>
      <h2>How it's paid for</h2>
      <p>GoFake is free and shows a few ads, always labelled. They are never chosen based on what you write or read here.</p>
      <h2>Who made it</h2>
      <p>GoFake is made by Krinal Gami, an indie maker who builds small products and shares how it goes. Say hi on X: <a href="https://x.com/GamiKrinal" target="_blank" rel="noopener noreferrer">@GamiKrinal</a>.</p>
      <h2>When it isn't a joke</h2>
      <p>If you're having a hard time for real, you can find a free, confidential helpline in your country at <a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">findahelpline.com</a>. If you're in danger, call your local emergency number.</p>
    </Page>
  );
}
