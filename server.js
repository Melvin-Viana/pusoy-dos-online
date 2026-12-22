const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

const rooms = {}; // roomCode -> game state

function createDeck() {
  const suits = ['♣', '♠', '♥', '♦']; // clubs < spades < hearts < diamonds
  const ranks = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];
  const deck = [];
  for (let r of ranks) {
    for (let s of suits) {
      deck.push({ rank: r, suit: s, value: ranks.indexOf(r), suitValue: suits.indexOf(s) });
    }
  }
  return deck;
}

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function cardToString(c) {
  return `${c.rank}${c.suit}`;
}

function isValidCombination(cards) {
  if (!cards || cards.length === 0) return null;
  const n = cards.length;
  if (n === 1) return { type: 'single', rank: cards[0].value, suit: cards[0].suitValue };
  if (n === 2) {
    if (cards[0].value === cards[1].value) {
      const maxSuit = Math.max(cards[0].suitValue, cards[1].suitValue);
      return { type: 'pair', rank: cards[0].value, suit: maxSuit };
    }
    return null;
  }
  if (n === 3) {
    if (cards.every(c => c.value === cards[0].value)) {
      return { type: 'triple', rank: cards[0].value };
    }
    return null;
  }
  if (n === 5) {
    const sorted = [...cards].sort((a,b) => a.value - b.value || a.suitValue - b.suitValue);
    const values = sorted.map(c => c.value);
    const isFlush = sorted.every(c => c.suit === sorted[0].suit);
    const isStraight = values[4] - values[0] === 4 && new Set(values).size === 5;
    const counts = {};
    values.forEach(v => counts[v] = (counts[v]||0)+1);
    const countVals = Object.values(counts).sort((a,b)=>b-a);
    const isFullHouse = countVals[0]===3 && countVals[1]===2;
    const isFour = countVals[0]===4;
    const isStraightFlush = isStraight && isFlush;

    if (isStraightFlush) return { type: 'straightflush', rank: values[4], suit: sorted[4].suitValue, category: 5 };
    if (isFour) return { type: 'four', rank: +Object.keys(counts).find(k=>counts[k]===4), category: 4 };
    if (isFullHouse) return { type: 'fullhouse', rank: +Object.keys(counts).find(k=>counts[k]===3), category: 3 };
    if (isFlush) return { type: 'flush', rank: values[4], suit: sorted[4].suitValue, category: 2 };
    if (isStraight) return { type: 'straight', rank: values[4], category: 1 };
    return null;
  }
  return null;
}

function beats(play, current) {
  if (!current) return true;
  if (play.cards.length !== current.cards.length) return false;
  const p = isValidCombination(play.cards);
  const c = isValidCombination(current.cards);
  if (!p || !c) return false;
  if (play.cards.length !== 5) {
    if (p.rank > c.rank) return true;
    if (p.rank === c.rank && p.suit > c.suit) return true;
    return false;
  }
  if (p.category > c.category) return true;
  if (p.category < c.category) return false;
  if (p.rank > c.rank) return true;
  if (p.rank === c.rank && p.suit && p.suit > c.suit) return true;
  return false;
}

function getLowestCardPlayer(hands) {
  let best = null, bestPlayer = 0;
  for (let i = 0; i < 4; i++) {
    for (let card of hands[i]) {
      if (card.rank === '3' && card.suit === '♣') return i;
      if (!best || card.value < best.value || (card.value === best.value && card.suitValue < best.suitValue)) {
        best = card;
        bestPlayer = i;
      }
    }
  }
  return bestPlayer;
}

io.on('connection', (socket) => {
  socket.on('join', (roomCode, name) => {
    if (!roomCode || roomCode.length < 3) return;
    if (!rooms[roomCode]) {
      rooms[roomCode] = {
        players: [],
        hands: [[],[],[],[]],
        currentPlayer: 0,
        currentPlay: null,
        passes: 0,
        started: false,
        winner: null,
        names: []
      };
    }
    const room = rooms[roomCode];
    if (room.players.length >= 4 || room.started) {
      socket.emit('error', 'Room full or already started');
      return;
    }
    const idx = room.players.length;
    room.players.push(socket.id);
    room.names[idx] = name || `Player ${idx+1}`;
    socket.join(roomCode);
    socket.room = roomCode;
    socket.playerIdx = idx;

    io.to(roomCode).emit('players', room.names, room.players.length);
    socket.emit('yourIndex', idx);

    if (room.players.length === 4) {
      let deck = shuffle(createDeck());
      for (let i = 0; i < 4; i++) {
        room.hands[i] = deck.slice(i*13, (i+1)*13);
      }
      room.currentPlayer = getLowestCardPlayer(room.hands);
      room.started = true;
      room.currentPlay = null;
      room.passes = 0;
      room.players.forEach((id, i) => {
        io.to(id).emit('deal', room.hands[i], room.currentPlayer, room.names);
      });
      io.to(roomCode).emit('start', room.currentPlayer, room.names);
    }
  });

  socket.on('play', (selected) => {
    const roomCode = socket.room;
    if (!roomCode || !rooms[roomCode]) return;
    const room = rooms[roomCode];
    if (socket.playerIdx !== room.currentPlayer || room.winner !== null) return;

    const hand = room.hands[socket.playerIdx];
    const cards = selected.map(s => hand.find(c => cardToString(c) === s)).filter(Boolean);
    if (cards.length !== selected.length) return socket.emit('error', 'Invalid cards');

    const combo = isValidCombination(cards);
    if (!combo) return socket.emit('error', 'Not a valid combination');

    if (!room.currentPlay && room.passes === 0) {
      const has3c = cards.some(c => c.rank === '3' && c.suit === '♣');
      if (!has3c) return socket.emit('error', 'First play must include 3♣');
    }

    if (room.currentPlay && !beats({cards}, room.currentPlay)) {
      return socket.emit('error', 'Does not beat current play');
    }

    room.hands[socket.playerIdx] = hand.filter(c => !cards.some(sc => cardToString(sc) === cardToString(c)));
    room.currentPlay = { cards, player: socket.playerIdx, type: combo.type };
    room.passes = 0;

    if (room.hands[socket.playerIdx].length === 0) {
      room.winner = socket.playerIdx;
      io.to(roomCode).emit('win', socket.playerIdx, room.names);
      return;
    }

    room.currentPlayer = (room.currentPlayer + 1) % 4;
    io.to(roomCode).emit('played', room.currentPlay, room.currentPlayer, room.hands.map(h => h.length));
  });

  socket.on('pass', () => {
    const roomCode = socket.room;
    if (!roomCode || !rooms[roomCode]) return;
    const room = rooms[roomCode];
    if (socket.playerIdx !== room.currentPlayer || !room.currentPlay || room.winner !== null) return;

    room.passes++;
    if (room.passes >= 3) {
      room.currentPlay = null;
      room.passes = 0;
    } else {
      room.currentPlayer = (room.currentPlayer + 1) % 4;
    }
    io.to(roomCode).emit('passed', room.currentPlayer, room.passes, room.currentPlay === null);
  });

  socket.on('disconnect', () => {
    const roomCode = socket.room;
    if (roomCode && rooms[roomCode]) {
      const room = rooms[roomCode];
      const idx = room.players.indexOf(socket.id);
      if (idx !== -1) {
        room.players.splice(idx, 1);
        room.names.splice(idx, 1);
        io.to(roomCode).emit('players', room.names, room.players.length);
        if (room.players.length === 0) delete rooms[roomCode];
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Pusoy Dos running on port ${PORT}`));
