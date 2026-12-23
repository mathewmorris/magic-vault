import Button from "./Button";

/**
 * Takes the place of Sign in and Sign out on previews, which have test users
 * instead of accounts. Opens the picker whether or not someone is signed in.
 * A plain form, so it works before the page's scripts load.
 */
export default function SelectUserButton() {
  return (
    <form action="/preview-login">
      <Button type="submit">Select user</Button>
    </form>
  );
}
