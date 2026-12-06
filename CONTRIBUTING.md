# Contributing

Thanks for taking the time to help! This is my personal portfolio, so the content (my projects, experience, photo and CV) is mine to write. Fixes and improvements to how the site works are very welcome.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## What you can help with

- **Bugs:** something broken on a browser, phone or screen size, or a console error.
- **Accessibility:** keyboard use, screen readers, contrast, "reduce motion".
- **Performance:** dropped frames in the intro or while scrolling, heavy assets.
- **Typos and broken links.**

Please do not open pull requests that change my personal content (job details, numbers, projects, photo, CV). If something there looks wrong, open an issue instead and I will update it.

## Reporting a bug

Open an [issue](https://github.com/Abhoy84/Abhoy_Mallik_protfolio/issues) with:

1. What happened, and what you expected.
2. Browser and version, device, and screen size.
3. Steps to reproduce (a link with `#section` or `?intro=0` helps).
4. A screenshot or screen recording if it is visual.

## Running it locally

There is no build step and nothing to install.

```powershell
git clone https://github.com/Abhoy84/Abhoy_Mallik_protfolio.git
cd Abhoy_Mallik_protfolio
python -m http.server 5500      # or VS Code → Live Server
```

Open http://localhost:5500. Add `?intro=0` to skip the intro while you work. How everything fits together is explained in [DOCUMENTATION.md](DOCUMENTATION.md).

## Making a change

1. Fork the repository and create a branch: `git checkout -b fix/short-description`.
2. Keep it plain **HTML, CSS and vanilla JavaScript**: no frameworks, no npm packages, no build step.
3. Keep the page working without JavaScript, with "reduce motion" switched on, and in recruiter mode.
4. If you change a CSS or JS file, bump its `?v=` number in `index.html` so browsers load the new version.
5. Go through the testing checklist in [DOCUMENTATION.md](DOCUMENTATION.md#10-testing-checklist) on a desktop and a phone size.
6. Never add personal data such as a phone number to any file: the repository is public.
7. Write a short commit message that says what changed and why, then open a pull request describing the change, with before/after screenshots for anything visual.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE), the same license as the code. My personal content (photo, CV, name and the text about me and my projects) is not covered by that license; see the License section of the [README](README.md#license).
