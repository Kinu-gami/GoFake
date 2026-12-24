import { Link } from 'react-router';
import { Page } from './Page.jsx';

export default function Terms() {
  return (
    <Page title="Terms of service" updated="19 December 2026">
      <p>By using GoFake you agree to these terms. If you don't agree, please don't use the site.</p>
      <h2>Who can use it</h2>
      <p>You must be at least 18.</p>
      <h2>Your fake</h2>
      <p>Your password and your secret code are the only keys to your fake. Anyone who has one can use it, and if you lose both while signed out, we can't give it back. You may not pretend to be a real person, or use a fake to deceive someone for money, photos, private details or anything else that could harm them.</p>
      <h2>Your messages</h2>
      <p>What you write stays yours. By publishing it you allow us to store it, check it, and show it on GoFake, free of charge, for as long as it's up. You're responsible for what you publish, and for having the right to publish it.</p>
      <p>You can edit or delete what you posted as your fake. Messages are public. We can't stop someone from copying one, and we may not be able to delete one you posted without a fake, because we don't know which are yours.</p>
      <h2>Rules</h2>
      <p>Follow the <Link to="/guidelines">rules</Link>. Don't break the law, don't use scripts to post or react, and don't try to get around our limits or find out who someone really is.</p>
      <h2>Moderation</h2>
      <p>We check messages automatically and by hand. We may decline, hide or remove any message or fake. We may also pass on information when the law requires it, or when someone's life is in danger.</p>
      <h2>Not professional help</h2>
      <p>Nothing here is medical, psychological or legal advice. Nobody watches the site around the clock, so don't rely on it in an emergency.</p>
      <h2>Ads and other sites</h2>
      <p>Ads are labelled. We aren't responsible for advertisers' products or websites. GIFs come from GIPHY and are covered by its terms.</p>
      <h2>No guarantees</h2>
      <p>GoFake is provided as it is. We don't promise that it will always work, or that every message is suitable. None of them has to be true. As far as the law allows, we aren't liable for loss caused by using it.</p>
      <h2>Changes</h2>
      <p>If we change these terms, the date at the top changes too. Using the site after that means you accept the new version.</p>
    </Page>
  );
}
