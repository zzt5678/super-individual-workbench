# delivery-board

A wall screen with today's deliveries. Two programs:

| folder | what | needs |
| --- | --- | --- |
| `api/` | keeps the list of deliveries | Python 3 |
| `web/` | the screen itself | Node 18+, and the address of the API in `API_URL` |

Start the API first. The screen checks it once at start and refuses to run without it.

    cd api && python3 api.py --port {{PORT}}
    cd web && API_URL=http://127.0.0.1:{{PORT}} PORT={{PORT2}} npm start

There are no dependencies to install in either folder.
