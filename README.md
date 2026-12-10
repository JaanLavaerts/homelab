To start:

- for every `.env.example` file, create a corresponding `.env` file in the same location and fill in any necessary values
- this repo only contains the stack files for Dockhand, `.env.example` files and host scripts, no data
- run `docker compose up -d` in root to get Dockhand up
- in Dockhand UI, run the stacks
- host scripts (`backup-script.sh`, `backup-check.sh`, `git-autopush.sh`) contain their cron line in the header
